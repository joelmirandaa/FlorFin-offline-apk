/** Utilitários dos testes da API local: banco SQLite em memória e chamadas com status, como o MockMvc. */
import { createRequire } from 'node:module'

import initSqlJs from 'sql.js'

import { migrate } from '../db/database'
import { wrapSqlJs } from '../db/drivers/sqljs'
import { addDays, type LocalDate } from './dates'
import { LocalApiError } from './errors'
import { createLocalApi } from './localApi'

const require = createRequire(import.meta.url)
const SQL = await initSqlJs({ locateFile: (file) => require.resolve(`sql.js/dist/${file}`) })

// oxlint-disable-next-line typescript/no-explicit-any -- as respostas são JSON livre nos testes
export type Json = any

export interface TestApi {
  /** Faz a chamada e devolve o status HTTP equivalente e o corpo. */
  send(method: string, path: string, body?: unknown): Promise<{ status: number; body: Json }>
  /** Faz a chamada e falha o teste se ela der erro. */
  ok(method: string, path: string, body?: unknown): Promise<Json>
  /** Cria uma conta com saldo de R$ 1.000,00 desde ontem e devolve o id. */
  createAccount(): Promise<string>
  /** Consulta direta no banco, para conferir o que foi gravado. */
  query(sql: string): Promise<Json[]>
  /** Muda a data de hoje no meio do teste. */
  setToday(date: LocalDate): void
  /** Avança o relógio (em segundos), para testar a espera do bloqueio. */
  advanceClock(seconds: number): void
}

/** Status de sucesso que os controllers Java devolviam: 201 na criação, 204 sem corpo, 200 no resto. */
function successStatus(method: string, path: string, result: unknown): number {
  if (result === undefined) return 204
  const creates = ['/api/accounts', '/api/cards', '/api/categories', '/api/transactions', '/api/installments']
  return method === 'POST' && creates.includes(path) ? 201 : 200
}

export async function createTestApi(today: LocalDate): Promise<TestApi> {
  const db = wrapSqlJs(new SQL.Database())
  await migrate(db)
  let current = today
  let clock = Date.parse(`${today}T12:00:00Z`)
  const handle = createLocalApi(db, { today: () => current, now: () => clock })

  const api: TestApi = {
    async send(method, path, body) {
      try {
        const result = await handle(method, path, body)
        return { status: successStatus(method, path.split('?')[0], result), body: result }
      } catch (error) {
        if (error instanceof LocalApiError) {
          return { status: error.status, body: { message: error.message, fields: error.fields } }
        }
        throw error
      }
    },
    async ok(method, path, body) {
      const response = await api.send(method, path, body)
      if (response.status >= 400) {
        throw new Error(`${method} ${path} → ${response.status}: ${JSON.stringify(response.body)}`)
      }
      return response.body
    },
    async createAccount() {
      const account = await api.ok('POST', '/api/accounts', {
        name: 'Banco',
        type: 'CORRENTE',
        initialBalance: 1000.0,
        balanceDate: addDays(current, -1),
      })
      return account.id
    },
    query: (sql) => db.query(sql),
    setToday(date) {
      current = date
    },
    advanceClock(seconds) {
      clock += seconds * 1000
    },
  }
  return api
}
