// Portado de finance/LedgerTest.java. Valores em centavos: 100000 = R$ 1.000,00.
import { beforeEach, describe, expect, it } from 'vitest'

import { addMonthsToMonth, type LocalDate } from './dates'
import { cycleOf, Ledger } from './ledger'
import { type Account, type Card, type InvoicePayment, isOverdue, type Kind, newId, type Transaction } from './model'

const TODAY = '2026-03-10'

let account: Account
let card: Card
let transactions: Transaction[]
let payments: InvoicePayment[]

beforeEach(() => {
  account = {
    id: newId(),
    name: 'Banco',
    institution: null,
    type: 'CORRENTE',
    initialBalance: 100000,
    balanceDate: '2026-03-01',
    archived: false,
    incomeDescription: null,
    incomeAmount: null,
    incomeFrequency: null,
    incomeFirstDate: null,
    incomeSeriesId: null,
  }
  card = {
    id: newId(),
    name: 'Cartão',
    institution: null,
    creditLimit: 200000,
    closingDay: 5,
    dueDay: 12,
    paymentAccountId: null,
    archived: false,
  }
  transactions = []
  payments = []
})

const ledger = (today: LocalDate = TODAY) => new Ledger(today, [account], [card], transactions, payments)

function base(kind: Kind, amount: number, date: LocalDate, description: string): Transaction {
  return {
    id: newId(),
    kind,
    description,
    amount,
    dueDate: date,
    status: 'PENDENTE',
    settledDate: null,
    frequency: 'UNICA',
    seriesId: null,
    accountId: null,
    cardId: null,
    invoiceMonth: null,
    categoryId: null,
    installmentPlanId: null,
    installmentNumber: null,
    subscriptionId: null,
  }
}

function tx(kind: Kind, amount: number, date: LocalDate): Transaction {
  const t = { ...base(kind, amount, date, `${kind} ${amount}`), accountId: account.id }
  transactions.push(t)
  return t
}

function purchase(amount: number, date: LocalDate): Transaction {
  const t = { ...base('DESPESA', amount, date, `Compra ${amount}`), cardId: card.id, invoiceMonth: cycleOf(card).invoiceFor(date) }
  transactions.push(t)
  return t
}

function settle(t: Transaction, date: LocalDate): Transaction {
  t.status = 'CONCLUIDA'
  t.settledDate = date
  t.accountId = account.id
  return t
}

describe('Ledger', () => {
  it('saldo atual só considera movimentações concluídas', () => {
    settle(tx('RECEITA', 50000, '2026-03-05'), '2026-03-05')
    settle(tx('DESPESA', 20000, '2026-03-06'), '2026-03-06')
    tx('DESPESA', 30000, '2026-03-20')
    expect(ledger().currentBalance()).toBe(130000)
  })

  it('movimentação anterior ao saldo informado não é contada de novo', () => {
    settle(tx('DESPESA', 10000, '2026-02-20'), '2026-02-20')
    expect(ledger().currentBalance()).toBe(100000)
  })

  it('pagar despesa não desconta duas vezes', () => {
    const bill = tx('DESPESA', 30000, '2026-03-20')
    const before = ledger().projectionAt('2026-03-31')
    settle(bill, TODAY)
    const after = ledger()
    expect(after.currentBalance()).toBe(70000)
    expect(after.projectionAt('2026-03-31')).toBe(before)
  })

  it('projeção respeita as datas', () => {
    tx('DESPESA', 80000, '2026-03-15')
    tx('RECEITA', 150000, '2026-03-25')
    const l = ledger()
    expect(l.projectionAt('2026-03-14')).toBe(100000)
    expect(l.projectionAt('2026-03-15')).toBe(20000)
    expect(l.projectionAt('2026-03-31')).toBe(170000)
  })

  it('disponível para gastar é o saldo menos o comprometido', () => {
    tx('DESPESA', 80000, '2026-03-15')
    tx('RECEITA', 150000, '2026-03-25')
    expect(ledger().availableToSpend('2026-03')).toBe(20000)
  })

  it('disponível para gastar não conta receita prevista', () => {
    tx('RECEITA', 150000, '2026-03-12')
    tx('DESPESA', 20000, '2026-03-20')
    const l = ledger()
    expect(l.availableToSpend('2026-03')).toBe(80000)
    expect(l.summary('2026-03').incomeExpected).toBe(150000)
    expect(l.currentBalance()).toBe(100000)
  })

  it('disponível para gastar não se aplica a mês passado', () => {
    expect(ledger().availableToSpend('2026-02')).toBeNull()
  })

  it('receita confirmada aumenta saldo e disponível', () => {
    const salary = tx('RECEITA', 150000, '2026-03-10')
    tx('DESPESA', 20000, '2026-03-20')
    expect(ledger().expectedIncome(account, '2026-03')).toBe(150000)
    settle(salary, TODAY)
    const l = ledger()
    expect(l.currentBalance()).toBe(250000)
    expect(l.availableToSpend('2026-03')).toBe(230000)
    expect(l.expectedIncome(account, '2026-03')).toBe(0)
    expect(l.summary('2026-03').incomeReceived).toBe(150000)
  })

  it('excluir despesa paga devolve o valor ao saldo', () => {
    const internet = settle(tx('DESPESA', 8500, '2026-03-10'), TODAY)
    expect(ledger().currentBalance()).toBe(91500)
    expect(ledger().hasMovements(account)).toBe(true)
    transactions.splice(transactions.indexOf(internet), 1)
    expect(ledger().currentBalance()).toBe(100000)
    expect(ledger().hasMovements(account)).toBe(false)
  })

  it('despesa não é paga e pendente ao mesmo tempo', () => {
    settle(tx('DESPESA', 8500, '2026-03-20'), TODAY)
    const summary = ledger().summary('2026-03')
    expect(summary.expensesPaid).toBe(8500)
    expect(summary.expensesPending).toBe(0)
    expect(summary.committed).toBe(0)
  })

  it('próximo vencimento mostra a atrasada primeiro', () => {
    tx('DESPESA', 5000, '2026-03-25')
    tx('DESPESA', 3000, '2026-03-02')
    tx('RECEITA', 99900, '2026-03-01')
    const due = ledger().nextDue()
    expect(due?.amount).toBe(3000)
    expect(due?.transaction && isOverdue(due.transaction, TODAY)).toBe(true)
  })

  it('próximo vencimento inclui fatura', () => {
    purchase(12000, '2026-03-01') // fatura de março, vence 12/03
    tx('DESPESA', 5000, '2026-03-25')
    const due = ledger().nextDue()
    expect(due?.invoice).not.toBeNull()
    expect(due?.dueDate).toBe('2026-03-12')
  })

  it('parcelas futuras do cartão', () => {
    const plan = newId()
    for (let i = 0; i < 3; i++) {
      const part = purchase(10000, '2026-03-08')
      part.installmentPlanId = plan
      part.invoiceMonth = addMonthsToMonth('2026-04', i)
    }
    const l = ledger()
    expect(l.futureInstallments(card, '2026-04')).toBe(20000)
    expect(l.availableLimit(card)).toBe(170000)
  })

  it('despesa atrasada continua comprometendo o saldo', () => {
    tx('DESPESA', 15000, '2026-03-02')
    const l = ledger()
    expect(l.projectionAt(TODAY)).toBe(85000)
    expect(l.summary('2026-03').overdue).toBe(15000)
  })

  it('compra no cartão só sai da conta no pagamento da fatura', () => {
    purchase(12000, '2026-03-08')
    purchase(8000, '2026-03-09')
    const l = ledger()
    const invoice = l.invoice(card, '2026-04')
    expect(invoice.total).toBe(20000)
    expect(invoice.dueDate).toBe('2026-04-12')
    expect(l.currentBalance()).toBe(100000)
    expect(l.projectionAt('2026-04-30')).toBe(80000)
    expect(l.availableLimit(card)).toBe(180000)

    payments.push({ id: newId(), cardId: card.id, invoiceMonth: '2026-04', amount: 20000, paidDate: '2026-04-12', accountId: account.id })
    const paid = ledger('2026-04-13')
    expect(paid.currentBalance()).toBe(80000)
    expect(paid.projectionAt('2026-04-30')).toBe(80000)
    expect(paid.availableLimit(card)).toBe(200000)
  })

  it('resumo conta a fatura uma vez só, pelo vencimento', () => {
    purchase(12000, '2026-03-01')
    tx('DESPESA', 5000, '2026-03-20')
    const march = ledger().summary('2026-03')
    expect(march.expensesPending).toBe(17000)
    expect(march.committed).toBe(17000)
  })

  it('fatura vencida sem pagamento fica atrasada', () => {
    purchase(6000, '2026-02-01')
    expect(ledger().invoice(card, '2026-02').status).toBe('ATRASADA')
  })

  it('conta arquivada não entra no saldo', () => {
    account.archived = true
    expect(ledger().currentBalance()).toBe(0)
  })

  it('saldo diário: real no passado, projetado de hoje em diante', () => {
    settle(tx('DESPESA', 10000, '2026-03-05'), '2026-03-05')
    tx('DESPESA', 20000, '2026-03-15')
    const daily = ledger().dailyBalance('2026-03-01', '2026-03-31')
    expect(daily.get('2026-03-04')).toBe(100000)
    expect(daily.get('2026-03-05')).toBe(90000)
    expect(daily.get('2026-03-14')).toBe(90000)
    expect(daily.get('2026-03-15')).toBe(70000)
    expect(daily.size).toBe(31)
  })
})
