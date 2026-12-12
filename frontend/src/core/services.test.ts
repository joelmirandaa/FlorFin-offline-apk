/**
 * Regras de negócio que não estavam nos testes da versão web: edição de lançamentos, recebimento regular,
 * categorias, perfil, cartões e parcelamentos. Tudo pela API local, com banco SQLite em memória.
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { createTestApi, type Json, type TestApi } from './api.testutil'
import { addDays, type LocalDate } from './dates'

const TODAY: LocalDate = '2026-12-08'

let t: TestApi
let send: TestApi['send']
let ok: TestApi['ok']

beforeEach(async () => {
  t = await createTestApi(TODAY)
  send = t.send
  ok = t.ok
})

const message = async (method: string, path: string, body?: unknown) => (await send(method, path, body)).body.message

async function newCard(extra: Json = {}): Promise<string> {
  return (await ok('POST', '/api/cards', { name: 'Roxinho', creditLimit: 3000, closingDay: 5, dueDay: 12, ...extra })).id
}

async function monthly(account: string, description = 'Academia', amount = 100): Promise<Json[]> {
  return ok('POST', '/api/transactions', { kind: 'DESPESA', description, amount, date: TODAY, accountId: account, frequency: 'MENSAL' })
}

describe('perfil', () => {
  it('troca o nome', async () => {
    expect((await ok('PATCH', '/api/auth/me', { name: '  Joel  ' })).name).toBe('Joel')
    expect((await ok('GET', '/api/auth/me')).name).toBe('Joel')
  })

  it('exige nome', async () => {
    expect((await send('PATCH', '/api/auth/me', { name: '' })).body.fields).toEqual({ name: 'Informe seu nome.' })
  })

  it('concluir o tutorial duas vezes não muda a data', async () => {
    await ok('POST', '/api/auth/me/tutorial', {})
    const [first] = await t.query('SELECT tutorial_completed_at AS at FROM profile')
    await ok('POST', '/api/auth/me/tutorial', {})
    const [second] = await t.query('SELECT tutorial_completed_at AS at FROM profile')
    expect(second.at).toBe(first.at)
  })
})

describe('apagar todos os dados', () => {
  it('volta o app ao estado de recém-instalado', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    await ok('PATCH', '/api/auth/me', { name: 'Joel' })
    await ok('POST', '/api/auth/me/tutorial', {})
    await ok('POST', '/api/categories', { name: 'Pets', kind: 'DESPESA' })
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'A', amount: 10, date: TODAY, accountId: account })
    await ok('POST', '/api/installments', { kind: 'DESPESA', description: 'TV', totalAmount: 300, installments: 3, firstDate: '2026-11-01', cardId: card })
    await ok('POST', `/api/cards/${card}/invoices/2026-11/payment`, { accountId: account, paidDate: TODAY })

    expect((await send('DELETE', '/api/data')).status).toBe(204)

    expect(await ok('GET', '/api/auth/me')).toMatchObject({ name: '', tutorialCompleted: false })
    expect(await ok('GET', '/api/accounts')).toEqual([])
    expect(await ok('GET', '/api/cards')).toEqual([])
    expect(await ok('GET', '/api/installments')).toEqual([])
    expect(await t.query('SELECT id FROM transactions')).toEqual([])
    expect(await t.query('SELECT id FROM invoice_payments')).toEqual([])
    expect(await ok('GET', '/api/categories')).toHaveLength(18)
  })
})

describe('categorias', () => {
  it('cria, renomeia e exclui, mantendo a ordem por tipo e nome', async () => {
    const created = await ok('POST', '/api/categories', { name: ' Pets ', kind: 'DESPESA' })
    expect(created.name).toBe('Pets')
    await ok('PUT', `/api/categories/${created.id}`, { name: 'Animais' })

    const list = await ok('GET', '/api/categories')
    const expenses = list.filter((c: Json) => c.kind === 'DESPESA').map((c: Json) => c.name)
    expect(expenses).toContain('Animais')
    expect(expenses).toEqual([...expenses].sort((a, b) => a.localeCompare(b, 'pt-BR')))
    expect(list[0].kind).toBe('DESPESA')

    expect((await send('DELETE', `/api/categories/${created.id}`)).status).toBe(204)
    expect((await send('DELETE', `/api/categories/${created.id}`)).status).toBe(404)
  })

  it('exige o tipo na criação', async () => {
    expect(await message('POST', '/api/categories', { name: 'X' })).toBe('Informe se a categoria é de receita ou despesa.')
  })

  it('excluir categoria deixa os lançamentos sem categoria', async () => {
    const account = await t.createAccount()
    const category = await ok('POST', '/api/categories', { name: 'Pets', kind: 'DESPESA' })
    const [tx] = await ok('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'Ração', amount: 50, date: TODAY, accountId: account, categoryId: category.id,
    })
    await ok('DELETE', `/api/categories/${category.id}`)
    expect((await ok('GET', `/api/transactions/${tx.id}`)).categoryId).toBeUndefined()
  })
})

describe('contas', () => {
  const salaryAccount = (income: Json | null) => ({
    name: 'Banco', type: 'CORRENTE', initialBalance: 0, balanceDate: TODAY, income,
  })

  it('recebimento único vira uma receita prevista sem série', async () => {
    const account = await ok('POST', '/api/accounts', salaryAccount({ amount: 250, date: TODAY, recurring: false }))
    const list = await ok('GET', `/api/transactions?accountId=${account.id}`)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ description: 'Banco', amount: 250, status: 'PREVISTA', frequency: 'UNICA' })
    expect(list[0].seriesId).toBeUndefined()
    expect(account.recurringIncome).toBeUndefined()
  })

  it('encerrar o recebimento regular apaga só as previsões futuras', async () => {
    const income = { description: 'Salário', amount: 1500, date: '2026-11-05', recurring: true, frequency: 'MENSAL' }
    const created = await ok('POST', '/api/accounts', { ...salaryAccount(income), balanceDate: '2026-11-01' })
    expect(created.recurringIncome).toEqual({ description: 'Salário', amount: 1500, frequency: 'MENSAL', firstDate: '2026-11-05' })
    expect(created.nextIncomeDate).toBe('2026-11-05')

    const updated = await ok('PUT', `/api/accounts/${created.id}`, { ...salaryAccount(null), balanceDate: '2026-11-01' })
    expect(updated.recurringIncome).toBeUndefined()
    // As de antes de hoje (atrasadas, ainda a confirmar) continuam; as de hoje em diante saíram.
    const left = await ok('GET', `/api/transactions?accountId=${created.id}&from=2026-01-01&to=2028-01-01`)
    expect(left.map((tx: Json) => tx.date)).toEqual(['2026-11-05', '2026-12-05'])
  })

  it('salvar a conta sem mudar o recebimento não refaz a série', async () => {
    const body = salaryAccount({ description: 'Salário', amount: 1500, date: TODAY, recurring: true, frequency: 'MENSAL' })
    const account = await ok('POST', '/api/accounts', body)
    const before = (await ok('GET', `/api/transactions?accountId=${account.id}&from=2026-01-01&to=2028-12-31`)).map((tx: Json) => tx.id)
    await ok('PUT', `/api/accounts/${account.id}`, { ...body, name: 'Banco novo' })
    const after = (await ok('GET', `/api/transactions?accountId=${account.id}&from=2026-01-01&to=2028-12-31`)).map((tx: Json) => tx.id)
    expect(after).toEqual(before)
  })

  it('valida o recebimento', async () => {
    const base = { amount: 100, date: TODAY, recurring: true }
    expect(await message('POST', '/api/accounts', salaryAccount({ ...base, frequency: 'ANUAL' })))
      .toBe('Escolha se o recebimento é semanal, quinzenal ou mensal.')
    expect(await message('POST', '/api/accounts', salaryAccount({ ...base, frequency: 'MENSAL', date: addDays(TODAY, -1) })))
      .toMatch(/de hoje em diante/)
    expect(await message('POST', '/api/accounts', salaryAccount({ recurring: true, frequency: 'MENSAL', date: TODAY })))
      .toBe('Informe o valor do recebimento.')
    expect((await send('POST', '/api/accounts', salaryAccount({ ...base, amount: 0 }))).body.fields)
      .toEqual({ 'income.amount': 'O valor precisa ser maior que zero.' })
    // Nada foi gravado nas tentativas que falharam.
    expect(await ok('GET', '/api/accounts')).toEqual([])
  })

  it('arquivar tira a conta do saldo e do painel; desarquivar devolve', async () => {
    const account = await t.createAccount()
    await ok('POST', `/api/accounts/${account}/archive`, {})
    let dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(0)
    expect(dashboard.accounts).toEqual([])
    expect(dashboard.hasAccounts).toBe(true)
    await ok('POST', `/api/accounts/${account}/unarchive`, {})
    dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.currentBalance).toBe(1000)
  })

  it('conta com pagamento de fatura também não pode ser excluída', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Mercado', amount: 50, date: '2026-11-20', cardId: card })
    await ok('POST', `/api/cards/${card}/invoices/2026-12/payment`, { accountId: account, paidDate: TODAY })
    expect((await ok('GET', '/api/accounts'))[0].hasMovements).toBe(true)
    expect((await send('DELETE', `/api/accounts/${account}`)).status).toBe(422)
  })
})

describe('cartões', () => {
  it('editar o fechamento vale só para compras novas', async () => {
    const card = await newCard()
    const [old] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'A', amount: 10, date: '2026-12-06', cardId: card })
    expect(old.invoiceMonth).toBe('2027-01')
    await ok('PUT', `/api/cards/${card}`, { name: 'Roxinho', creditLimit: 3000, closingDay: 10, dueDay: 17 })
    const [later] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'B', amount: 10, date: '2026-12-06', cardId: card })
    expect(later.invoiceMonth).toBe('2026-12')
    expect((await ok('GET', `/api/transactions/${old.id}`)).invoiceMonth).toBe('2027-01')
  })

  it('arquivar some do painel; excluir apaga compras e parcelamentos', async () => {
    const card = await newCard()
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'A', amount: 10, date: TODAY, cardId: card })
    await ok('POST', '/api/installments', { kind: 'DESPESA', description: 'TV', totalAmount: 300, installments: 3, firstDate: TODAY, cardId: card })
    await ok('POST', `/api/cards/${card}/archive`, {})
    expect((await ok('GET', '/api/dashboard')).cards).toEqual([])
    expect((await ok('GET', '/api/cards'))[0].archived).toBe(true)

    expect((await send('DELETE', `/api/cards/${card}`)).status).toBe(204)
    expect(await t.query('SELECT id FROM transactions')).toEqual([])
    expect(await ok('GET', '/api/installments')).toEqual([])
  })

  it('lista as faturas em ordem e valida o pagamento', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'A', amount: 10, date: '2026-10-01', cardId: card })
    const invoices = await ok('GET', `/api/cards/${card}/invoices`)
    expect(invoices.map((i: Json) => i.month)).toEqual(['2026-10', '2027-01'])
    expect(invoices[0].status).toBe('ATRASADA')

    expect(await message('POST', `/api/cards/${card}/invoices/2027-01/payment`, { accountId: account, paidDate: TODAY }))
      .toBe('Esta fatura não tem valor a pagar.')
    expect(await message('POST', `/api/cards/${card}/invoices/2026-10/payment`, { accountId: account, paidDate: addDays(TODAY, 1) }))
      .toBe('A data do pagamento não pode ser no futuro.')
    expect((await send('POST', `/api/cards/${card}/invoices/2026-10/payment`, {})).body.fields)
      .toEqual({ accountId: 'Escolha a carteira.', paidDate: 'Informe a data.' })
    expect(await message('DELETE', `/api/cards/${card}/invoices/2026-10/payment`)).toBe('Esta fatura não tem pagamento registrado.')

    const paid = await ok('POST', `/api/cards/${card}/invoices/2026-10/payment`, { accountId: account, paidDate: TODAY })
    expect(paid).toMatchObject({ status: 'PAGA', paidDate: TODAY, paidFromAccountId: account, total: 10 })
  })

  it('valida os campos do cartão', async () => {
    const response = await send('POST', '/api/cards', { name: 'X', creditLimit: -1, closingDay: 0, dueDay: 32 })
    expect(response.body.fields).toEqual({
      creditLimit: 'O limite não pode ser negativo.',
      closingDay: 'Use um dia de 1 a 31.',
      dueDay: 'Use um dia de 1 a 31.',
    })
  })
})

describe('edição de lançamentos', () => {
  it('"esta e as próximas" muda as pendentes seguintes e mantém as datas delas', async () => {
    const account = await t.createAccount()
    const series = await monthly(account)
    await ok('POST', `/api/transactions/${series[3].id}/settle`, { accountId: account })

    await ok('PUT', `/api/transactions/${series[1].id}?scope=FOLLOWING`, {
      kind: 'DESPESA', description: 'Academia nova', amount: 120, date: addDays(series[1].date, 2), accountId: account,
    })
    const all = await ok('GET', `/api/transactions?from=2026-01-01&to=2028-12-31`)
    const byId = new Map(all.map((tx: Json) => [tx.id, tx]))
    expect(byId.get(series[0].id)).toMatchObject({ description: 'Academia', amount: 100 })
    expect(byId.get(series[1].id)).toMatchObject({ description: 'Academia nova', amount: 120, date: addDays(series[1].date, 2) })
    expect(byId.get(series[2].id)).toMatchObject({ description: 'Academia nova', amount: 120, date: series[2].date })
    // A já paga não muda.
    expect(byId.get(series[3].id)).toMatchObject({ description: 'Academia', amount: 100, status: 'PAGA' })
    expect(byId.get(series[11].id)).toMatchObject({ amount: 120 })
  })

  it('"só esta" muda apenas o lançamento escolhido', async () => {
    const account = await t.createAccount()
    const series = await monthly(account)
    await ok('PUT', `/api/transactions/${series[0].id}`, { kind: 'DESPESA', description: 'X', amount: 1, date: TODAY, accountId: account })
    expect((await ok('GET', `/api/transactions/${series[1].id}`)).description).toBe('Academia')
  })

  it('mover para o cartão calcula a fatura; voltar para a conta limpa a fatura', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    const [tx] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY, accountId: account })
    const moved = await ok('PUT', `/api/transactions/${tx.id}`, { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY, cardId: card })
    expect(moved).toMatchObject({ cardId: card, invoiceMonth: '2027-01', status: 'NO_CARTAO' })
    expect(moved.accountId).toBeUndefined()
    const back = await ok('PUT', `/api/transactions/${tx.id}`, { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY, accountId: account })
    expect(back.invoiceMonth).toBeUndefined()
    expect(back.cardId).toBeUndefined()
  })

  it('recusa trocar o tipo, mover concluído para o cartão e mudar o cartão de uma parcela', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    const [tx] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY, accountId: account })
    expect(await message('PUT', `/api/transactions/${tx.id}`, { kind: 'RECEITA', description: 'X', amount: 10, date: TODAY }))
      .toMatch(/transformar uma receita em despesa/)
    await ok('POST', `/api/transactions/${tx.id}/settle`, {})
    expect(await message('PUT', `/api/transactions/${tx.id}`, { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY, cardId: card }))
      .toBe('Reabra o lançamento antes de movê-lo para um cartão.')

    await ok('POST', '/api/installments', { kind: 'DESPESA', description: 'TV', totalAmount: 300, installments: 3, firstDate: TODAY, cardId: card })
    const [part] = await ok('GET', `/api/transactions?cardId=${card}&from=2026-01-01&to=2028-12-31`)
    expect(await message('PUT', `/api/transactions/${part.id}`, { kind: 'DESPESA', description: 'TV', amount: 100, date: TODAY, accountId: account }))
      .toBe('Para mudar o cartão de um parcelamento, exclua e cadastre de novo.')
    expect(await message('DELETE', `/api/transactions/${part.id}`)).toBe('Esta é uma parcela. Para excluir, use a tela de parcelamentos.')
  })

  it('pagar com outro valor e reabrir', async () => {
    const account = await t.createAccount()
    const [tx] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Luz', amount: 100, date: TODAY, accountId: account })
    const paid = await ok('POST', `/api/transactions/${tx.id}/settle`, { amount: 98.5 })
    expect(paid).toMatchObject({ amount: 98.5, status: 'PAGA', settledDate: TODAY })
    expect((await ok('GET', '/api/dashboard')).currentBalance).toBe(901.5)

    const reopened = await ok('POST', `/api/transactions/${tx.id}/reopen`, {})
    expect(reopened.status).toBe('PENDENTE')
    expect(reopened.settledDate).toBeUndefined()
    expect(await message('POST', `/api/transactions/${tx.id}/reopen`, {})).toBe('Este lançamento ainda está pendente.')
    expect((await ok('GET', '/api/dashboard')).currentBalance).toBe(1000)
  })

  it('não paga compra no cartão nem lançamento sem conta', async () => {
    const card = await newCard()
    const [purchase] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY, cardId: card })
    expect(await message('POST', `/api/transactions/${purchase.id}/settle`, {})).toBe('Compras no cartão são pagas pela fatura.')
    const [loose] = await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'X', amount: 10, date: TODAY })
    expect(await message('POST', `/api/transactions/${loose.id}/settle`, {})).toBe('Escolha a carteira em que o valor entrou ou saiu.')
  })

  it('criar já pago marca só a primeira ocorrência', async () => {
    const account = await t.createAccount()
    const created = await ok('POST', '/api/transactions', {
      kind: 'DESPESA', description: 'Aluguel', amount: 900, date: TODAY, accountId: account, frequency: 'MENSAL', settled: true,
    })
    expect(created.map((tx: Json) => tx.status)).toEqual(['PAGA', ...Array(11).fill('PENDENTE')])
    expect(await message('POST', '/api/transactions', { kind: 'DESPESA', description: 'X', amount: 1, date: TODAY, settled: true }))
      .toBe('Escolha a carteira em que o valor entrou ou saiu.')
  })

  it('filtra a lista por status, texto e categoria', async () => {
    const account = await t.createAccount()
    const categories = await ok('GET', '/api/categories')
    const food = categories.find((c: Json) => c.name === 'Alimentação').id
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Mercado Bom', amount: 10, date: '2026-12-01', accountId: account, categoryId: food })
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Farmácia', amount: 10, date: '2026-12-20', accountId: account })
    expect((await ok('GET', '/api/transactions?status=ATRASADA')).map((tx: Json) => tx.description)).toEqual(['Mercado Bom'])
    expect((await ok('GET', '/api/transactions?q=mercado')).map((tx: Json) => tx.description)).toEqual(['Mercado Bom'])
    expect((await ok('GET', `/api/transactions?categoryId=${food}`))).toHaveLength(1)
    // Sem período, lista o mês atual em ordem de data.
    expect((await ok('GET', '/api/transactions')).map((tx: Json) => tx.date)).toEqual(['2026-12-01', '2026-12-20'])
  })
})

describe('parcelamentos', () => {
  it('na conta: parcelas pagas contam no progresso e no saldo restante', async () => {
    const account = await t.createAccount()
    const plan = await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'Curso', totalAmount: 1000, installments: 4, firstDate: TODAY, accountId: account, frequency: 'QUINZENAL',
    })
    expect(plan).toMatchObject({ installmentAmount: 250, firstDate: TODAY, lastDate: '2027-01-19', paidCount: 0, nextDate: TODAY, finished: false })

    const detail = await ok('GET', `/api/installments/${plan.id}`)
    expect(detail.schedule.map((tx: Json) => tx.installmentNumber)).toEqual([1, 2, 3, 4])
    await ok('POST', `/api/transactions/${detail.schedule[0].id}/settle`, {})

    const [listed] = await ok('GET', '/api/installments')
    expect(listed).toMatchObject({ paidCount: 1, remainingAmount: 750, nextDate: '2026-12-22' })
  })

  it('no cartão: a parcela conta como paga quando a fatura dela é paga', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    const plan = await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'TV', totalAmount: 300, installments: 3, firstDate: '2026-11-01', cardId: card,
    })
    await ok('POST', `/api/cards/${card}/invoices/2026-11/payment`, { accountId: account, paidDate: TODAY })
    expect((await ok('GET', `/api/installments/${plan.id}`)).plan).toMatchObject({ paidCount: 1, remainingAmount: 200 })
  })

  it('pelo valor da parcela: o total é parcela × quantidade e a compra aparece uma vez só na fatura', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    const plan = await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'Celular', installmentAmount: 150.25, installments: 4, firstDate: TODAY, cardId: card,
    })
    expect(plan).toMatchObject({
      totalAmount: 601, installmentAmount: 150.25, paymentMethod: 'CARTAO', paidCount: 0, currentNumber: 1, remainingCount: 4,
    })
    // Uma movimentação por parcela, cada uma na fatura do seu mês: nada de lançamento duplicado.
    expect(await t.query('SELECT invoice_month, amount FROM transactions ORDER BY installment_number')).toEqual([
      { invoice_month: '2027-01-01', amount: 15025 },
      { invoice_month: '2027-02-01', amount: 15025 },
      { invoice_month: '2027-03-01', amount: 15025 },
      { invoice_month: '2027-04-01', amount: 15025 },
    ])
    const invoice = await ok('GET', `/api/cards/${card}/invoices/2027-01`)
    expect(invoice.purchases.map((tx: Json) => [tx.description, tx.installmentPlanId])).toEqual([['Celular (1/4)', plan.id]])

    // O total ocupa o limite; cada fatura paga devolve a parcela dela.
    expect((await ok('GET', '/api/cards')).find((c: Json) => c.id === card).availableLimit).toBe(2399)
    await ok('POST', `/api/cards/${card}/invoices/2027-01/payment`, { accountId: account, paidDate: TODAY })
    expect((await ok('GET', '/api/cards')).find((c: Json) => c.id === card).availableLimit).toBe(2549.25)
    expect((await ok('GET', `/api/installments/${plan.id}`)).plan).toMatchObject({ paidCount: 1, currentNumber: 1, remainingCount: 3 })
  })

  it('progresso: a parcela atual acompanha as datas que já passaram', async () => {
    const plan = await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'Sofá', installmentAmount: 100, installments: 10, firstDate: '2026-10-01', paymentMethod: 'CARNE',
    })
    expect(plan).toMatchObject({ currentNumber: 3, paidCount: 0, remainingCount: 10, paymentMethod: 'CARNE' })
    const future = await ok('POST', '/api/installments', {
      kind: 'DESPESA', description: 'Curso', installmentAmount: 100, installments: 3, firstDate: '2027-02-01',
    })
    expect(future).toMatchObject({ currentNumber: 0, paymentMethod: 'OUTRO' })
  })

  it('valida onde foi feita a compra', async () => {
    const card = await newCard()
    const body = { kind: 'DESPESA', description: 'TV', installmentAmount: 100, installments: 3, firstDate: TODAY }
    expect(await message('POST', '/api/installments', { ...body, paymentMethod: 'CARTAO' })).toBe('Escolha em qual cartão a compra foi feita.')
    expect(await message('POST', '/api/installments', { ...body, cardId: card, paymentMethod: 'BOLETO' }))
      .toBe('Compra no cartão: a forma de pagamento é o próprio cartão.')
    expect((await ok('POST', '/api/installments', { ...body, paymentMethod: 'BOLETO' })).paymentMethod).toBe('BOLETO')
    expect((await ok('POST', '/api/installments', { ...body, kind: 'RECEITA' })).paymentMethod).toBeUndefined()
    expect((await send('POST', '/api/installments', { ...body, installmentAmount: 0 })).body.fields)
      .toEqual({ installmentAmount: 'O valor da parcela precisa ser maior que zero.' })
    expect((await send('POST', '/api/installments', { kind: 'DESPESA', description: 'TV', installments: 3, firstDate: TODAY })).body.fields)
      .toEqual({ installmentAmount: 'Informe o valor da parcela.' })
  })

  it('valida frequência e tipo; excluir apaga todas as parcelas', async () => {
    const card = await newCard()
    const body = { kind: 'DESPESA', description: 'TV', totalAmount: 300, installments: 3, firstDate: TODAY }
    expect(await message('POST', '/api/installments', { ...body, frequency: 'UNICA' })).toBe('Escolha a frequência das parcelas.')
    expect(await message('POST', '/api/installments', { ...body, cardId: card, frequency: 'SEMANAL' }))
      .toBe('No cartão, as parcelas são sempre mensais.')
    expect(await message('POST', '/api/installments', { ...body, kind: 'RECEITA', cardId: card }))
      .toBe('Só despesas podem ser parceladas no cartão.')
    expect((await send('POST', '/api/installments', { ...body, installments: 1, totalAmount: 0.01 })).body.fields)
      .toEqual({ totalAmount: 'Valor muito baixo.', installments: 'Use pelo menos 2 parcelas.' })

    const plan = await ok('POST', '/api/installments', body)
    expect((await send('DELETE', `/api/installments/${plan.id}`)).status).toBe(204)
    expect(await t.query('SELECT id FROM transactions')).toEqual([])
    expect((await send('GET', `/api/installments/${plan.id}`)).status).toBe(404)
  })
})

describe('painel', () => {
  it('mostra atrasados, próximo vencimento de fatura e o mês passado sem "disponível"', async () => {
    const account = await t.createAccount()
    const card = await newCard()
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Velha', amount: 20, date: '2026-12-01', accountId: account })
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Compra', amount: 50, date: '2026-11-01', cardId: card })

    const dashboard = await ok('GET', '/api/dashboard')
    expect(dashboard.overdue.map((tx: Json) => tx.description)).toEqual(['Velha'])
    expect(dashboard.nextDue).toMatchObject({ description: 'Fatura Roxinho', amount: 50, status: 'ATRASADA', cardId: card, invoiceMonth: '2026-11' })
    expect(dashboard.summary.overdue).toBe(70)
    expect(dashboard.cards[0]).toMatchObject({ invoiceMonth: '2026-11', invoiceTotal: 50, availableLimit: 2950 })

    const past = await ok('GET', '/api/dashboard?month=2026-10')
    expect(past.availableToSpend).toBeUndefined()
    expect(past.summary.committed).toBe(0)
  })

  it('a data de hoje vem do aparelho e muda os cálculos', async () => {
    const account = await t.createAccount()
    await ok('POST', '/api/transactions', { kind: 'DESPESA', description: 'Luz', amount: 100, date: '2026-12-10', accountId: account })
    expect((await ok('GET', '/api/transactions'))[0].status).toBe('PENDENTE')
    t.setToday('2026-12-11')
    expect((await ok('GET', '/api/transactions'))[0].status).toBe('ATRASADA')
  })
})

describe('carteiras e receitas avulsas', () => {
  it('o primeiro uso cria as carteiras padrão zeradas, uma vez só', async () => {
    await ok('PATCH', '/api/auth/me', { name: 'Joel' })
    const accounts = await ok('GET', '/api/accounts')
    expect(accounts.map((a: Json) => [a.name, a.type, a.balance, a.balanceDate])).toEqual(
      expect.arrayContaining([
        ['Dinheiro em espécie', 'DINHEIRO', 0, TODAY],
        ['Salário', 'CORRENTE', 0, TODAY],
      ]),
    )
    await ok('PATCH', '/api/auth/me', { name: 'Joel Miranda' })
    expect(await ok('GET', '/api/accounts')).toHaveLength(2)
  })

  it('carteira sem data do saldo usa hoje e o recebimento leva o nome da carteira', async () => {
    const account = await ok('POST', '/api/accounts', {
      name: 'Auxílio faculdade', type: 'CORRENTE', initialBalance: 100,
      income: { amount: 400, date: TODAY, recurring: true, frequency: 'MENSAL' },
    })
    expect(account.balanceDate).toBe(TODAY)
    expect(account.recurringIncome.description).toBe('Auxílio faculdade')
  })

  it('receita manual é avulsa, recebida e numa carteira', async () => {
    const account = (await ok('POST', '/api/accounts', { name: 'Extras', type: 'CORRENTE', initialBalance: 1000 })).id
    const income = { kind: 'RECEITA', description: 'Manutenção', amount: 200, date: TODAY }
    expect(await message('POST', '/api/transactions', { ...income, settled: true, settledDate: TODAY }))
      .toBe('Escolha a carteira em que o dinheiro entrou.')
    expect(await message('POST', '/api/transactions', { ...income, accountId: account, frequency: 'MENSAL', settled: true }))
      .toMatch(/não se repetem/)
    expect(await message('POST', '/api/transactions', { ...income, accountId: account }))
      .toMatch(/quando o dinheiro entrar/)

    await ok('POST', '/api/transactions', { ...income, accountId: account, settled: true, settledDate: TODAY })
    const accounts = await ok('GET', '/api/accounts')
    expect(accounts.find((a: Json) => a.id === account).balance).toBe(1200)
  })
})

describe('assinaturas no cartão', () => {
  const charges = async () =>
    t.query("SELECT due_date, invoice_month, amount FROM transactions WHERE subscription_id IS NOT NULL ORDER BY due_date")
  const limit = async (card: string) => (await ok('GET', '/api/cards')).find((c: Json) => c.id === card).availableLimit
  const create = (card: string, extra: Json = {}) =>
    ok('POST', '/api/subscriptions', { cardId: card, name: 'Netflix', amount: 55.9, billingDay: 15, ...extra })

  it('lança a cobrança do mês na fatura e só ela ocupa o limite; os meses seguintes entram quando chegam', async () => {
    const card = await newCard()
    const sub = await create(card)
    expect(sub).toMatchObject({ status: 'ATIVA', amount: 55.9, billingDay: 15, nextChargeDate: '2026-12-15', cardName: 'Roxinho' })
    expect(await charges()).toEqual([{ due_date: '2026-12-15', invoice_month: '2027-01-01', amount: 5590 }])
    expect(await limit(card)).toBe(2944.1)
    const invoice = await ok('GET', `/api/cards/${card}/invoices/2027-01`)
    expect(invoice.purchases.map((tx: Json) => [tx.description, tx.subscriptionId])).toEqual([['Netflix', sub.id]])

    t.setToday('2027-01-20')
    await ok('GET', '/api/subscriptions')
    expect((await charges()).map((c: Json) => c.due_date)).toEqual(['2026-12-15', '2027-01-15'])

    // Meses sem abrir o app: cada mês que passou entra uma vez, os futuros não.
    t.setToday('2027-03-01')
    expect((await ok('GET', '/api/subscriptions'))[0].nextChargeDate).toBe('2027-03-15')
    expect((await charges()).map((c: Json) => c.due_date)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15', '2027-03-15'])
    await ok('GET', '/api/dashboard')
    expect(await charges()).toHaveLength(4)
  })

  it('se o dia da cobrança já passou neste mês, a primeira é no mês que vem', async () => {
    const card = await newCard()
    expect(await create(card, { billingDay: 5 })).toMatchObject({ nextChargeDate: '2027-01-05' })
    expect(await charges()).toEqual([])
    expect(await limit(card)).toBe(3000)
  })

  it('reajuste vale para a cobrança que ainda não aconteceu e para os próximos meses', async () => {
    const card = await newCard()
    const sub = await create(card)
    const body = { cardId: card, name: 'Netflix Premium', amount: 60, billingDay: 15 }
    await ok('PUT', `/api/subscriptions/${sub.id}`, body)
    expect((await charges()).map((c: Json) => c.amount)).toEqual([6000])

    t.setToday('2026-12-20')
    await ok('PUT', `/api/subscriptions/${sub.id}`, { ...body, amount: 70 })
    t.setToday('2027-01-02')
    await ok('GET', '/api/subscriptions')
    expect((await charges()).map((c: Json) => c.amount)).toEqual([6000, 7000])
    expect(await message('PUT', `/api/subscriptions/${sub.id}`, { ...body, cardId: await newCard() }))
      .toBe('Para trocar o cartão, cancele esta assinatura e cadastre de novo no outro cartão.')
  })

  it('pausada não lança nada; ao retomar, volta a cobrar a partir do mês atual', async () => {
    const card = await newCard()
    const sub = await create(card)
    expect(await ok('POST', `/api/subscriptions/${sub.id}/pause`)).toMatchObject({ status: 'PAUSADA' })
    expect(await charges()).toEqual([])
    expect(await limit(card)).toBe(3000)

    t.setToday('2027-02-10')
    await ok('GET', '/api/subscriptions')
    expect(await charges()).toEqual([])
    expect(await ok('POST', `/api/subscriptions/${sub.id}/resume`)).toMatchObject({ status: 'ATIVA', nextChargeDate: '2027-02-15' })
    expect((await charges()).map((c: Json) => c.due_date)).toEqual(['2027-02-15'])
  })

  it('cancelada para de entrar nas faturas seguintes; o que já foi cobrado fica', async () => {
    const card = await newCard()
    const sub = await create(card)
    t.setToday('2026-12-15')
    expect(await ok('POST', `/api/subscriptions/${sub.id}/cancel`)).toMatchObject({ status: 'CANCELADA', canceledAt: '2026-12-15' })
    t.setToday('2027-03-01')
    await ok('GET', '/api/subscriptions')
    expect((await charges()).map((c: Json) => c.due_date)).toEqual(['2026-12-15'])
    expect(await message('POST', `/api/subscriptions/${sub.id}/resume`)).toBe('Só assinaturas pausadas podem ser retomadas.')
    expect(await message('PUT', `/api/subscriptions/${sub.id}`, { cardId: card, name: 'X', amount: 1, billingDay: 1 }))
      .toBe('Esta assinatura foi cancelada.')
  })

  it('a cobrança só é alterada pela assinatura; valida os campos', async () => {
    const card = await newCard()
    await create(card)
    const [charge] = await ok('GET', `/api/transactions?cardId=${card}`)
    const expected = 'Esta é a cobrança de uma assinatura. Para mudar o valor, pausar ou cancelar, use a tela de assinaturas.'
    expect(await message('DELETE', `/api/transactions/${charge.id}`)).toBe(expected)
    expect(await message('PUT', `/api/transactions/${charge.id}`, { kind: 'DESPESA', description: 'X', amount: 1, date: TODAY, cardId: card }))
      .toBe(expected)
    expect((await send('POST', '/api/subscriptions', { name: '', amount: 0, billingDay: 32 })).body.fields).toEqual({
      cardId: 'Escolha o cartão.',
      name: 'Informe o nome da assinatura.',
      amount: 'O valor precisa ser maior que zero.',
      billingDay: 'Use um dia de 1 a 31.',
    })
  })

  it('entra no backup e um backup antigo, sem assinaturas, ainda restaura', async () => {
    const card = await newCard()
    await create(card)
    const backup = await ok('GET', '/api/backup')
    expect(backup.data.subscriptions).toHaveLength(1)
    await ok('POST', '/api/backup', backup)
    expect(await ok('GET', '/api/subscriptions')).toHaveLength(1)
    const { subscriptions: _ignored, ...older } = backup.data
    await ok('POST', '/api/backup', { ...backup, schemaVersion: 2, data: { ...older, transactions: [] } })
    expect(await ok('GET', '/api/subscriptions')).toEqual([])
  })
})
