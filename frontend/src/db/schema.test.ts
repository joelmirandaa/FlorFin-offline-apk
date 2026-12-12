import { createRequire } from 'node:module'

import initSqlJs from 'sql.js'
import { beforeEach, describe, expect, it } from 'vitest'

import { type Database, migrate } from './database'
import { wrapSqlJs } from './drivers/sqljs'
import { MIGRATIONS, SCHEMA_VERSION } from './schema'

const require = createRequire(import.meta.url)
const SQL = await initSqlJs({ locateFile: (file) => require.resolve(`sql.js/dist/${file}`) })

let db: Database

beforeEach(async () => {
  db = wrapSqlJs(new SQL.Database())
  await migrate(db)
})

async function addAccount(id = 'conta-1') {
  await db.run(
    `INSERT INTO accounts (id, name, type, initial_balance, balance_date) VALUES (?, 'Nubank', 'CORRENTE', 150000, '2026-12-01')`,
    [id],
  )
}

async function addCard(id = 'cartao-1') {
  await db.run(
    `INSERT INTO cards (id, name, credit_limit, closing_day, due_day, payment_account_id)
     VALUES (?, 'Roxinho', 500000, 3, 10, 'conta-1')`,
    [id],
  )
}

describe('migrações', () => {
  it('cria o esquema completo e registra a versão', async () => {
    const tables = await db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    expect(tables.map((t) => t.name)).toEqual([
      'accounts',
      'app_lock',
      'cards',
      'categories',
      'installment_plans',
      'invoice_payments',
      'profile',
      'schema_version',
      'subscriptions',
      'transactions',
    ])
    const [{ version }] = await db.query<{ version: number }>('SELECT version FROM schema_version')
    expect(version).toBe(SCHEMA_VERSION)
  })

  it('é idempotente: rodar de novo não duplica nada', async () => {
    await migrate(db)
    const [{ total }] = await db.query<{ total: number }>('SELECT count(*) AS total FROM categories')
    expect(total).toBe(18)
    const [{ perfis }] = await db.query<{ perfis: number }>('SELECT count(*) AS perfis FROM profile')
    expect(perfis).toBe(1)
  })

  it('V3: parcelamentos já salvos ganham a forma de pagamento sem mudar valores', async () => {
    const old = wrapSqlJs(new SQL.Database())
    await old.exec('CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (2);')
    await old.exec(MIGRATIONS[0])
    await old.exec(MIGRATIONS[1])
    await old.exec(`
      INSERT INTO cards (id, name, credit_limit, closing_day, due_day) VALUES ('c1', 'Roxinho', 500000, 3, 10);
      INSERT INTO installment_plans (id, kind, description, total_amount, installments, first_date, frequency, card_id)
        VALUES ('p1', 'DESPESA', 'TV', 120000, 10, '2026-10-20', 'MENSAL', 'c1');
      INSERT INTO installment_plans (id, kind, description, total_amount, installments, first_date, frequency)
        VALUES ('p2', 'DESPESA', 'Sofá', 90000, 3, '2026-10-20', 'MENSAL');
      INSERT INTO installment_plans (id, kind, description, total_amount, installments, first_date, frequency)
        VALUES ('p3', 'RECEITA', 'Venda', 30000, 3, '2026-10-20', 'MENSAL');
    `)
    await migrate(old)
    expect(await old.query('SELECT id, total_amount, payment_method FROM installment_plans ORDER BY id')).toEqual([
      { id: 'p1', total_amount: 120000, payment_method: 'CARTAO' },
      { id: 'p2', total_amount: 90000, payment_method: 'OUTRO' },
      { id: 'p3', total_amount: 30000, payment_method: null },
    ])
  })

  it('recusa um banco de uma versão mais nova do app', async () => {
    await db.run('UPDATE schema_version SET version = ?', [SCHEMA_VERSION + 1])
    await expect(migrate(db)).rejects.toThrow(/Atualize o aplicativo/)
  })

  it('cria as categorias padrão de receita e despesa', async () => {
    const rows = await db.query<{ kind: string; total: number }>(
      'SELECT kind, count(*) AS total FROM categories GROUP BY kind ORDER BY kind',
    )
    expect(rows).toEqual([
      { kind: 'DESPESA', total: 13 },
      { kind: 'RECEITA', total: 5 },
    ])
  })
})

describe('restrições', () => {
  it('guarda dinheiro em centavos inteiros', async () => {
    await addAccount()
    const [{ initial_balance }] = await db.query<{ initial_balance: number }>('SELECT initial_balance FROM accounts')
    expect(initial_balance).toBe(150000)
  })

  it('exige recebimento regular completo ou vazio', async () => {
    await expect(
      db.run(
        `INSERT INTO accounts (id, name, type, initial_balance, balance_date, income_amount)
         VALUES ('x', 'Conta', 'CORRENTE', 0, '2026-12-01', 300000)`,
      ),
    ).rejects.toThrow(/CHECK/)
  })

  it('só permite lançamento no cartão se for despesa com mês de fatura', async () => {
    await addAccount()
    await addCard()
    await expect(
      db.run(
        `INSERT INTO transactions (id, kind, description, amount, due_date, status, frequency, card_id)
         VALUES ('t1', 'DESPESA', 'Mercado', 5000, '2026-12-05', 'PENDENTE', 'UNICA', 'cartao-1')`,
      ),
    ).rejects.toThrow(/CHECK/)
  })

  it('exige data de conclusão em lançamento concluído', async () => {
    await expect(
      db.run(
        `INSERT INTO transactions (id, kind, description, amount, due_date, status, frequency)
         VALUES ('t1', 'RECEITA', 'Salário', 300000, '2026-12-05', 'CONCLUIDA', 'MENSAL')`,
      ),
    ).rejects.toThrow(/CHECK/)
  })

  it('aplica as chaves estrangeiras (apagar cartão apaga seus lançamentos)', async () => {
    await addAccount()
    await addCard()
    await db.run(
      `INSERT INTO transactions (id, kind, description, amount, due_date, status, frequency, card_id, invoice_month)
       VALUES ('t1', 'DESPESA', 'Mercado', 5000, '2026-12-05', 'PENDENTE', 'UNICA', 'cartao-1', '2026-12-01')`,
    )
    await db.run("DELETE FROM accounts WHERE id = 'conta-1'")
    const [card] = await db.query<{ payment_account_id: string | null }>('SELECT payment_account_id FROM cards')
    expect(card.payment_account_id).toBeNull()

    await db.run("DELETE FROM cards WHERE id = 'cartao-1'")
    expect(await db.query('SELECT id FROM transactions')).toEqual([])
  })
})

describe('transações', () => {
  it('desfaz tudo quando algo falha no meio', async () => {
    await expect(
      db.transaction(async () => {
        await addAccount('a')
        await addAccount('a')
      }),
    ).rejects.toThrow()
    expect(await db.query('SELECT id FROM accounts')).toEqual([])
  })

  it('desfaz só a transação interna quando ela falha', async () => {
    await db.transaction(async () => {
      await addAccount('a')
      await db
        .transaction(async () => {
          await addAccount('b')
          throw new Error('falhou')
        })
        .catch(() => undefined)
    })
    expect(await db.query('SELECT id FROM accounts')).toEqual([{ id: 'a' }])
  })
})
