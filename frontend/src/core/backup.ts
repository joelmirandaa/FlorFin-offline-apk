/**
 * Backup: todos os dados do app num único arquivo JSON, para guardar fora do celular e restaurar depois
 * (em outro aparelho ou após reinstalar). O arquivo leva as linhas das tabelas como estão no banco.
 */
import type { Database, Row, SqlValue } from '../db/database'
import { SCHEMA_VERSION } from '../db/schema'
import { BusinessError } from './errors'

export const BACKUP_APP = 'florfin-offline'

/** Tabelas na ordem em que podem ser gravadas sem quebrar as chaves estrangeiras. */
const TABLES = [
  'profile',
  'categories',
  'accounts',
  'cards',
  'subscriptions',
  'installment_plans',
  'transactions',
  'invoice_payments',
] as const

type Table = (typeof TABLES)[number]

/** Tabelas criadas depois da primeira versão: backups antigos não as têm, e restaurar deixa essas tabelas vazias. */
const ADDED_LATER: ReadonlySet<Table> = new Set(['subscriptions'])

export interface Backup {
  app: typeof BACKUP_APP
  schemaVersion: number
  exportedAt: string
  data: Record<Table, Row[]>
}

const INVALID = 'Este arquivo não é um backup válido da FlorFin.'

export async function exportBackup(db: Database): Promise<Backup> {
  const data = {} as Record<Table, Row[]>
  for (const table of TABLES) {
    data[table] = await db.query(`SELECT * FROM ${table} ORDER BY rowid`)
  }
  return { app: BACKUP_APP, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSqlValue(value: unknown): value is SqlValue {
  return value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
}

/** Confere o formato do arquivo antes de tocar no banco. Devolve as linhas de cada tabela. */
function validate(input: unknown, columns: Record<Table, Set<string>>): Record<Table, Row[]> {
  if (!isObject(input) || input.app !== BACKUP_APP || !isObject(input.data)) {
    throw new BusinessError(INVALID)
  }
  if (typeof input.schemaVersion !== 'number' || input.schemaVersion > SCHEMA_VERSION) {
    throw new BusinessError('Este backup foi feito numa versão mais nova da FlorFin. Atualize o aplicativo.')
  }
  const data = input.data
  const result = {} as Record<Table, Row[]>
  for (const table of TABLES) {
    const rows = data[table] === undefined && ADDED_LATER.has(table) ? [] : data[table]
    if (!Array.isArray(rows)) throw new BusinessError(INVALID)
    for (const row of rows) {
      if (!isObject(row)) throw new BusinessError(INVALID)
      for (const [column, value] of Object.entries(row)) {
        if (!columns[table].has(column) || !isSqlValue(value)) throw new BusinessError(INVALID)
      }
    }
    result[table] = rows as Row[]
  }
  if (result.profile.length !== 1) throw new BusinessError(INVALID)
  return result
}

/** Troca todos os dados do app pelos do backup. Se qualquer linha falhar, nada muda. */
export async function importBackup(db: Database, input: unknown): Promise<void> {
  const columns = {} as Record<Table, Set<string>>
  for (const table of TABLES) {
    const info = await db.query<{ name: string }>(`PRAGMA table_info(${table})`)
    columns[table] = new Set(info.map((column) => column.name))
  }
  const data = validate(input, columns)

  try {
    await db.transaction(async () => {
      for (const table of [...TABLES].reverse()) {
        await db.run(`DELETE FROM ${table}`)
      }
      for (const table of TABLES) {
        for (const row of data[table]) {
          const names = Object.keys(row)
          if (names.length === 0) throw new BusinessError(INVALID)
          await db.run(
            `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
            names.map((name) => row[name]),
          )
        }
      }
    })
  } catch (error) {
    if (error instanceof BusinessError) throw error
    // Restrição do banco (chave repetida, valor fora do permitido, referência quebrada): o arquivo está corrompido.
    console.warn('Backup recusado pelo banco', error)
    throw new BusinessError(INVALID)
  }
}
