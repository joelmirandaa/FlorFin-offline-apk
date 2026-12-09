/** Backup: exportar todos os dados e restaurar em outro aparelho (outro banco), sem perder nada. */
import { beforeEach, describe, expect, it } from 'vitest'

import { SCHEMA_VERSION } from '../db/schema'
import { createTestApi, type Json, type TestApi } from './api.testutil'

const TODAY = '2026-12-08'

let t: TestApi

beforeEach(async () => {
  t = await createTestApi(TODAY)
})

/** Monta um app com um pouco de tudo: perfil, categoria nova, conta com salário, cartão, parcelamento e fatura paga. */
async function fillData(api: TestApi): Promise<void> {
  await api.ok('PATCH', '/api/auth/me', { name: 'Joel' })
  await api.ok('POST', '/api/auth/me/tutorial', {})
  const category = await api.ok('POST', '/api/categories', { name: 'Pets', kind: 'DESPESA' })
  const account = await api.ok('POST', '/api/accounts', {
    name: 'Nubank', type: 'CORRENTE', initialBalance: 1500, balanceDate: '2026-11-01',
    income: { description: 'Salário', amount: 3000, date: '2026-11-05', recurring: true, frequency: 'MENSAL' },
  })
  const card = await api.ok('POST', '/api/cards', { name: 'Roxinho', creditLimit: 2000, closingDay: 5, dueDay: 12, paymentAccountId: account.id })
  const [tx] = await api.ok('POST', '/api/transactions', {
    kind: 'DESPESA', description: 'Ração', amount: 89.9, date: '2026-12-01', accountId: account.id, categoryId: category.id,
  })
  await api.ok('POST', `/api/transactions/${tx.id}/settle`, {})
  await api.ok('POST', '/api/installments', { kind: 'DESPESA', description: 'TV', totalAmount: 1200, installments: 10, firstDate: '2026-10-20', cardId: card.id })
  await api.ok('POST', `/api/cards/${card.id}/invoices/2026-11/payment`, { accountId: account.id, paidDate: TODAY })
}

/** Tudo o que as telas mostram, para comparar antes e depois da restauração. */
async function snapshot(api: TestApi): Promise<Json> {
  return {
    me: await api.ok('GET', '/api/auth/me'),
    categories: await api.ok('GET', '/api/categories'),
    accounts: await api.ok('GET', '/api/accounts'),
    cards: await api.ok('GET', '/api/cards'),
    installments: await api.ok('GET', '/api/installments'),
    transactions: await api.ok('GET', '/api/transactions?from=2026-01-01&to=2028-12-31'),
    dashboard: await api.ok('GET', '/api/dashboard'),
  }
}

describe('backup', () => {
  it('exporta e restaura em outro aparelho com tudo igual', async () => {
    await fillData(t)
    const backup = JSON.parse(JSON.stringify(await t.ok('GET', '/api/backup')))
    expect(backup).toMatchObject({ app: 'florfin-offline', schemaVersion: SCHEMA_VERSION })
    expect(backup.data.transactions.length).toBeGreaterThan(10)

    const other = await createTestApi(TODAY)
    await other.ok('POST', '/api/accounts', { name: 'Vai sumir', type: 'CORRENTE', initialBalance: 1, balanceDate: TODAY })
    expect((await other.send('POST', '/api/backup', backup)).status).toBe(204)
    expect(await snapshot(other)).toEqual(await snapshot(t))

    // O banco restaurado continua funcionando normalmente.
    await other.ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Nova', amount: 1, date: TODAY })
  })

  it('recusa arquivo que não é backup e não mexe em nada', async () => {
    await fillData(t)
    const before = await snapshot(t)
    const invalid = 'Este arquivo não é um backup válido da FlorFin.'
    const backup = JSON.parse(JSON.stringify(await t.ok('GET', '/api/backup')))

    const cases: Json[] = [
      null,
      { foo: 1 },
      { ...backup, app: 'outro' },
      { ...backup, data: { ...backup.data, accounts: 'x' } },
      { ...backup, data: { ...backup.data, profile: [] } },
      // Coluna que não existe (e que poderia tentar injetar SQL pelo nome).
      { ...backup, data: { ...backup.data, categories: [{ id: 'a', 'name) VALUES (1); DROP TABLE accounts; --': 1 }] } },
      { ...backup, data: { ...backup.data, categories: [{ ...backup.data.categories[0], name: { x: 1 } }] } },
      // Referência quebrada: lançamento numa conta que não está no arquivo.
      { ...backup, data: { ...backup.data, accounts: [], cards: [], installment_plans: [], invoice_payments: [] } },
      // Valor fora do permitido pelo banco.
      { ...backup, data: { ...backup.data, cards: [{ ...backup.data.cards[0], closing_day: 40 }] } },
    ]
    for (const body of cases) {
      const response = await t.send('POST', '/api/backup', body)
      expect(response).toEqual({ status: 422, body: { message: invalid, fields: {} } })
    }
    expect(await snapshot(t)).toEqual(before)
  })

  it('recusa backup de uma versão mais nova do app', async () => {
    const backup = JSON.parse(JSON.stringify(await t.ok('GET', '/api/backup')))
    const response = await t.send('POST', '/api/backup', { ...backup, schemaVersion: 99 })
    expect(response.body.message).toBe('Este backup foi feito numa versão mais nova da FlorFin. Atualize o aplicativo.')
  })
})
