/**
 * Fluxos principais pela API local com banco SQLite de verdade (sql.js em memória).
 * Portado de ApiIntegrationTest.java; os testes de login, CSRF e separação entre usuários não se aplicam
 * (o app offline tem um único usuário).
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestApi, type Json, type TestApi } from './api.testutil'
import { addDays, addMonths, type LocalDate } from './dates'

const TODAY: LocalDate = '2026-12-08'

let t: TestApi
const send = (method: string, path: string, body?: unknown) => t.send(method, path, body)
const ok = (method: string, path: string, body?: unknown) => t.ok(method, path, body)
const createAccount = () => t.createAccount()

beforeEach(async () => {
  t = await createTestApi(TODAY)
})

const yearRange = () => `from=${addMonths(TODAY, -1)}&to=${addMonths(TODAY, 14)}`

describe('API local', () => {
  it('pagar despesa atualiza o saldo sem duplicar', async () => {
    const account = await createAccount()
    const [tx] = await ok('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'Energia', amount: 120.0, date: TODAY, accountId: account,
    })
    expect((await ok('POST', `/api/transactions/${tx.id}/settle`, {})).status).toBe('PAGA')

    const dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(880)
    expect(dashboard.projectedEndOfMonth).toBe(880)

    expect((await send('POST', `/api/transactions/${tx.id}/settle`, {})).status).toBe(422)
  })

  it('parcelamento no cartão distribui nas faturas', async () => {
    await createAccount()
    const card = await ok('POST', '/api/cards', { name: 'Roxinho', creditLimit: 3000.0, closingDay: 5, dueDay: 12 })
    const plan = await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'Geladeira', totalAmount: 1000.0, installments: 3, firstDate: '2026-03-01', cardId: card.id,
    })
    expect(plan.installmentAmount).toBe(333.33)

    const march = await ok('GET', `/api/cards/${card.id}/invoices/2026-03`)
    expect(march.invoice.total).toBe(333.33)
    expect(march.purchases[0].description).toBe('Geladeira (1/3)')
    expect((await ok('GET', `/api/cards/${card.id}/invoices/2026-05`)).invoice.total).toBe(333.34)
  })

  it('conta com salário recorrente só entra no saldo quando recebido', async () => {
    const accountBody = (amount: number) => ({
      name: 'Salário Tecban', institution: 'Tecban', type: 'CORRENTE', initialBalance: 1000.0, balanceDate: TODAY,
      income: { description: 'Salário', amount, date: TODAY, recurring: true, frequency: 'MENSAL' },
    })
    const account = (await ok('POST', '/api/accounts', accountBody(1500))).id

    let list = await ok('GET', `/api/transactions?kind=RECEITA&accountId=${account}&${yearRange()}`)
    expect(list).toHaveLength(12)
    expect(new Set(list.map((t: Json) => t.status))).toEqual(new Set(['PREVISTA']))
    let dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(1000)
    expect(dashboard.availableToSpend).toBe(1000)
    expect(dashboard.summary.incomeExpected).toBe(1500)
    expect(dashboard.accounts[0].expectedIncome).toBe(1500)

    await ok('POST', `/api/transactions/${list[0].id}/settle`, { accountId: account })
    dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(2500)
    expect(dashboard.summary.incomeReceived).toBe(1500)
    expect(dashboard.accounts[0].balance).toBe(2500)

    // Alterar o valor refaz só as previsões futuras: o recebido fica e nada se repete na mesma data.
    await ok('PUT', `/api/accounts/${account}`, accountBody(1600))
    list = await ok('GET', `/api/transactions?kind=RECEITA&accountId=${account}&${yearRange()}`)
    const dates = list.map((t: Json) => t.date)
    expect(new Set(dates).size).toBe(dates.length)
    expect(list.filter((t: Json) => t.status === 'RECEBIDA').map((t: Json) => t.date)).toEqual([TODAY])
    expect(list.filter((t: Json) => t.status === 'PREVISTA').every((t: Json) => t.amount === 1600)).toBe(true)

    // Com movimentação, não pode ser excluída, só arquivada.
    expect((await send('DELETE', `/api/accounts/${account}`)).status).toBe(422)
    expect((await send('POST', `/api/accounts/${account}/archive`, {})).status).toBe(200)
  })

  it('conta sem movimentação pode ser excluída e leva as previsões', async () => {
    const account = (
      await ok('POST', '/api/accounts', {
        name: 'Freela', type: 'CORRENTE', initialBalance: 0, balanceDate: TODAY,
        income: { amount: 300.0, date: TODAY, recurring: true, frequency: 'QUINZENAL' },
      })
    ).id
    expect(await ok('GET', `/api/transactions?kind=RECEITA&${yearRange()}`)).toHaveLength(26)

    expect((await send('DELETE', `/api/accounts/${account}`)).status).toBe(204)
    expect(await ok('GET', `/api/transactions?kind=RECEITA&${yearRange()}`)).toHaveLength(0)
  })

  it('despesa mensal paga pela conta, e a exclusão estorna', async () => {
    const account = await createAccount()
    const created = await ok('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'Internet', amount: 85.0, date: TODAY, accountId: account, frequency: 'MENSAL',
    })
    expect(created).toHaveLength(12)
    const internet = created[0].id
    let dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.summary.committed).toBe(85)
    expect(dashboard.availableToSpend).toBe(915)
    expect(dashboard.nextDue.description).toBe('Internet')

    const payment = { accountId: account, amount: 85.0, date: TODAY }
    await ok('POST', `/api/transactions/${internet}/settle`, payment)
    expect((await send('POST', `/api/transactions/${internet}/settle`, payment)).status).toBe(422)
    dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(915)
    expect(dashboard.availableToSpend).toBe(915)
    expect(dashboard.summary.expensesPaid).toBe(85)
    expect(dashboard.summary.committed).toBe(0)
    expect((await ok('GET', `/api/transactions/${internet}`)).accountId).toBe(account)

    // Lançamento pago não pode ficar sem conta.
    const noAccount = { kind: 'DESPESA', description: 'Internet', amount: 85.0, date: TODAY }
    expect((await send('PUT', `/api/transactions/${internet}`, noAccount)).status).toBe(422)

    expect((await send('DELETE', `/api/transactions/${internet}`)).status).toBe(204)
    expect((await ok('GET', '/api/dashboard')).currentBalance).toBe(1000)
  })

  it('excluir esta e as próximas preserva o que já foi pago', async () => {
    const account = await createAccount()
    const created = await ok('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'Academia', amount: 100.0, date: TODAY, accountId: account, frequency: 'MENSAL',
    })
    const [first, second] = created
    await ok('POST', `/api/transactions/${second.id}/settle`, { accountId: account })

    expect((await send('DELETE', `/api/transactions/${first.id}?scope=FOLLOWING`)).status).toBe(204)

    const list = await ok('GET', `/api/transactions?${yearRange()}`)
    expect(list.map((t: Json) => t.id)).toEqual([second.id])
    expect((await ok('GET', '/api/dashboard')).currentBalance).toBe(900)
  })

  it('compra parcelada no cartão só sai da conta no pagamento da fatura', async () => {
    const account = await createAccount()
    const card = (await ok('POST', '/api/cards', { name: 'Roxinho', creditLimit: 3000.0, closingDay: 5, dueDay: 12 })).id
    await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'Geladeira', totalAmount: 900.0, installments: 3, firstDate: TODAY, cardId: card,
    })
    let cards = await ok('GET', '/api/cards')
    expect(cards[0].availableLimit).toBe(2100)
    expect(cards[0].currentInvoice.total).toBe(300)
    expect(cards[0].futureInstallments).toBe(600)
    const dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(1000)
    expect(dashboard.cards[0].invoiceTotal).toBe(300)
    expect(dashboard.cards[0].futureInstallments).toBe(600)

    const month = cards[0].currentInvoice.month
    const pay = { accountId: account, paidDate: TODAY }
    expect((await send('POST', `/api/cards/${card}/invoices/${month}/payment`, pay)).status).toBe(200)
    expect((await send('POST', `/api/cards/${card}/invoices/${month}/payment`, pay)).status).toBe(422)
    expect((await ok('GET', '/api/dashboard')).currentBalance).toBe(700)
    cards = await ok('GET', '/api/cards')
    expect(cards[0].availableLimit).toBe(2400)

    // Desfazer o pagamento devolve o valor à conta.
    await ok('DELETE', `/api/cards/${card}/invoices/${month}/payment`)
    expect((await ok('GET', '/api/dashboard')).currentBalance).toBe(1000)
  })

  it('tutorial aparece até ser concluído', async () => {
    expect((await ok('GET', '/api/auth/me')).tutorialCompleted).toBe(false)
    await ok('POST', '/api/auth/me/tutorial', {})
    expect((await ok('GET', '/api/auth/me')).tutorialCompleted).toBe(true)
  })
})

describe('validação e erros', () => {
  it('campos obrigatórios voltam com mensagem por campo (400)', async () => {
    const response = await send('POST', '/api/transactions', { description: ' ', amount: 0 })
    expect(response.status).toBe(400)
    expect(response.body.message).toBe('Confira os campos destacados.')
    expect(response.body.fields).toEqual({
      kind: 'Escolha receita ou despesa.',
      description: 'Informe a descrição.',
      amount: 'O valor precisa ser maior que zero.',
      date: 'Informe a data.',
    })
  })

  it('valor com mais de 2 casas é inválido', async () => {
    const response = await send('POST', '/api/accounts', {
      name: 'Banco', type: 'CORRENTE', initialBalance: 10.123, balanceDate: TODAY,
    })
    expect(response.body.fields).toEqual({ initialBalance: 'Valor inválido.' })
  })

  it('data ou opção inexistente é requisição inválida', async () => {
    const response = await send('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'X', amount: 1, date: '2026-02-30',
    })
    expect(response).toEqual({ status: 400, body: { message: 'Requisição inválida.', fields: {} } })
  })

  it('registro inexistente é 404', async () => {
    expect((await send('GET', '/api/transactions/nao-existe')).status).toBe(404)
    expect((await send('GET', '/api/rota-que-nao-existe')).status).toBe(404)
  })

  it('não lança receita no cartão nem paga compra fora da fatura', async () => {
    const card = (await ok('POST', '/api/cards', { name: 'C', creditLimit: 100, closingDay: 5, dueDay: 12 })).id
    const response = await send('POST', '/api/transactions', {
      kind: 'RECEITA', description: 'X', amount: 1, date: TODAY, cardId: card,
    })
    expect(response).toMatchObject({ status: 422, body: { message: 'Só despesas podem ser lançadas no cartão.' } })
  })

  it('categoria precisa ser do mesmo tipo do lançamento', async () => {
    const categories = await ok('GET', '/api/categories')
    const income = categories.find((c: Json) => c.kind === 'RECEITA')
    const response = await send('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'X', amount: 1, date: TODAY, categoryId: income.id,
    })
    expect(response.body.message).toBe('Escolha uma categoria de despesa.')
  })

  it('pagamento não pode ser no futuro', async () => {
    const account = await createAccount()
    const [tx] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'X', amount: 1, date: TODAY, accountId: account })
    const response = await send('POST', `/api/transactions/${tx.id}/settle`, { date: addDays(TODAY, 1) })
    expect(response.status).toBe(422)
  })
})

describe('painel, calendário e relatórios', () => {
  it('calendário traz todos os dias do mês com saldo e itens', async () => {
    const account = await createAccount()
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Aluguel', amount: 900, date: '2026-12-20', accountId: account })
    const calendar = await ok('GET', '/api/calendar?month=2026-12')
    expect(calendar.days).toHaveLength(31)
    const day20 = calendar.days.find((d: Json) => d.date === '2026-12-20')
    expect(day20.items[0]).toMatchObject({ type: 'DESPESA', description: 'Aluguel', amount: 900, status: 'PENDENTE' })
    expect(day20.balance).toBe(100)
    expect(day20.projected).toBe(true)
    expect(calendar.days.find((d: Json) => d.date === '2026-12-01').projected).toBe(false)
  })

  it('relatório soma por mês e por categoria', async () => {
    const account = await createAccount()
    const categories = await ok('GET', '/api/categories')
    const food = categories.find((c: Json) => c.name === 'Alimentação')
    await ok('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'Mercado', amount: 200, date: TODAY, accountId: account, categoryId: food.id,
    })
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Outro', amount: 50, date: TODAY, accountId: account })
    const report = await ok('GET', '/api/reports?from=2026-11&to=2026-12')
    expect(report.months.map((m: Json) => m.month)).toEqual(['2026-11', '2026-12'])
    expect(report.months[1].expenses).toBe(250)
    expect(report.expensesByCategory).toEqual([
      { categoryId: food.id, name: 'Alimentação', total: 200 },
      { name: 'Sem categoria', total: 50 },
    ])
    expect((await send('GET', '/api/reports?from=2026-12&to=2026-11')).status).toBe(422)
  })

  it('mês inválido é recusado com mensagem', async () => {
    const response = await send('GET', '/api/dashboard?month=12-2026')
    expect(response).toMatchObject({ status: 422, body: { message: 'Mês inválido. Use o formato AAAA-MM.' } })
  })
})
