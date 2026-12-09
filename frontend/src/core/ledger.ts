/**
 * Motor de cálculo financeiro. Recebe os dados já carregados e não acessa o banco, para ser testado isolado.
 * Portado de finance/Ledger.java; as regras estão em docs/ciclos/ciclo-1-regras-financeiras.md.
 */
import { addDays, endOfMonth, type LocalDate, monthOf, type YearMonth } from './dates'
import {
  type Account,
  type Card,
  type InvoicePayment,
  isCardPurchase,
  isOverdue,
  signed,
  type Transaction,
} from './model'
import type { Cents } from './money'
import { InvoiceCycle } from './rules'

export type InvoiceStatus = 'ABERTA' | 'FECHADA' | 'PAGA' | 'ATRASADA'

export interface Invoice {
  card: Card
  month: YearMonth
  closingDate: LocalDate
  dueDate: LocalDate
  total: Cents
  status: InvoiceStatus
  payment: InvoicePayment | null
}

/** Quanto ainda falta pagar. Uma fatura paga não compromete mais nada. */
export function remaining(invoice: Invoice): Cents {
  return invoice.payment ? 0 : invoice.total
}

/** Entrada ou saída futura (ou atrasada) que afeta a projeção. Valor positivo entra, negativo sai. */
export interface LedgerEvent {
  date: LocalDate
  signedAmount: Cents
  description: string
  transactionId: string | null
  invoice: Invoice | null
}

/** Despesa ou fatura a pagar mais próxima. */
export interface Due {
  dueDate: LocalDate
  amount: Cents
  description: string
  transaction: Transaction | null
  invoice: Invoice | null
}

export interface MonthSummary {
  incomeReceived: Cents
  incomeExpected: Cents
  expensesPaid: Cents
  expensesPending: Cents
  committed: Cents
  overdue: Cents
}

export function cycleOf(card: Card): InvoiceCycle {
  return new InvoiceCycle(card.closingDay, card.dueDay)
}

export class Ledger {
  readonly today: LocalDate
  readonly accounts: readonly Account[]
  readonly cards: readonly Card[]
  readonly transactions: readonly Transaction[]
  readonly payments: readonly InvoicePayment[]

  constructor(
    today: LocalDate,
    accounts: readonly Account[],
    cards: readonly Card[],
    transactions: readonly Transaction[],
    payments: readonly InvoicePayment[],
  ) {
    this.today = today
    this.accounts = accounts
    this.cards = cards
    this.transactions = transactions
    this.payments = payments
  }

  // ---------------------------------------------------------------- saldos

  /** Saldo informado + movimentações concluídas desde a data do saldo + pagamentos de fatura feitos pela conta. */
  accountBalance(account: Account): Cents {
    return this.accountBalanceAt(account, null)
  }

  /** Saldo da conta ao fim do dia `date` (null = sem limite). */
  accountBalanceAt(account: Account, date: LocalDate | null): Cents {
    let balance = account.initialBalance
    for (const tx of this.transactions) {
      if (
        !isCardPurchase(tx) &&
        tx.status === 'CONCLUIDA' &&
        tx.accountId === account.id &&
        tx.settledDate !== null &&
        tx.settledDate >= account.balanceDate &&
        (date === null || tx.settledDate <= date)
      ) {
        balance += signed(tx.kind, tx.amount)
      }
    }
    for (const payment of this.payments) {
      if (
        payment.accountId === account.id &&
        payment.paidDate >= account.balanceDate &&
        (date === null || payment.paidDate <= date)
      ) {
        balance -= payment.amount
      }
    }
    return balance
  }

  /** Soma dos saldos calculados das contas ativas. */
  currentBalance(): Cents {
    return this.activeAccounts().reduce((total, account) => total + this.accountBalance(account), 0)
  }

  /** Saldo ao fim de um dia passado, considerando só contas cujo saldo informado já existia. */
  balanceAt(date: LocalDate): Cents {
    return this.activeAccounts()
      .filter((account) => account.balanceDate <= date)
      .reduce((total, account) => total + this.accountBalanceAt(account, date), 0)
  }

  private activeAccounts(): Account[] {
    return this.accounts.filter((account) => !account.archived)
  }

  // ---------------------------------------------------------------- faturas

  invoice(card: Card, month: YearMonth): Invoice {
    const cycle = cycleOf(card)
    let total = 0
    for (const tx of this.transactions) {
      if (tx.cardId === card.id && tx.invoiceMonth === month) total += tx.amount
    }
    const payment = this.payments.find((p) => p.cardId === card.id && p.invoiceMonth === month) ?? null
    const closing = cycle.closingDate(month)
    const due = cycle.dueDate(month)
    let status: InvoiceStatus
    if (payment) {
      status = 'PAGA'
    } else if (this.today < closing) {
      status = 'ABERTA'
    } else if (this.today > due && total > 0) {
      status = 'ATRASADA'
    } else {
      status = 'FECHADA'
    }
    return { card, month, closingDate: closing, dueDate: due, total, status, payment }
  }

  /** Todas as faturas que têm compras ou pagamento, mais a atual, em ordem de mês. */
  invoices(card: Card): Invoice[] {
    const months = new Set<YearMonth>([cycleOf(card).invoiceFor(this.today)])
    for (const tx of this.transactions) {
      if (tx.cardId === card.id && tx.invoiceMonth) months.add(tx.invoiceMonth)
    }
    for (const payment of this.payments) {
      if (payment.cardId === card.id) months.add(payment.invoiceMonth)
    }
    return [...months].sort().map((month) => this.invoice(card, month))
  }

  /** Fatura que recebe compras feitas hoje. */
  currentInvoice(card: Card): Invoice {
    return this.invoice(card, cycleOf(card).invoiceFor(this.today))
  }

  /** Limite total menos tudo o que ainda não foi pago, inclusive parcelas futuras. */
  availableLimit(card: Card): Cents {
    const used = this.invoices(card).reduce((total, invoice) => total + remaining(invoice), 0)
    return card.creditLimit - used
  }

  // ---------------------------------------------------------------- projeção

  /** Entradas e saídas ainda não concluídas. Atrasos contam como se fossem hoje, porque continuam comprometendo. */
  pendingEvents(): LedgerEvent[] {
    const events: LedgerEvent[] = []
    for (const tx of this.transactions) {
      if (!isCardPurchase(tx) && tx.status === 'PENDENTE') {
        events.push({
          date: this.atLeastToday(tx.dueDate),
          signedAmount: signed(tx.kind, tx.amount),
          description: tx.description,
          transactionId: tx.id,
          invoice: null,
        })
      }
    }
    for (const card of this.cards) {
      for (const invoice of this.invoices(card)) {
        if (!invoice.payment && invoice.total > 0) {
          events.push({
            date: this.atLeastToday(invoice.dueDate),
            signedAmount: -invoice.total,
            description: `Fatura ${card.name}`,
            transactionId: null,
            invoice,
          })
        }
      }
    }
    // Ordenação estável, como List.sort do Java.
    return events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  }

  /** Saldo projetado ao fim do dia informado (hoje ou depois). */
  projectionAt(date: LocalDate): Cents {
    let result = this.currentBalance()
    for (const event of this.pendingEvents()) {
      if (event.date <= date) result += event.signedAmount
    }
    return result
  }

  /** Saldo ao fim de cada dia do período: real para dias passados, projetado de hoje em diante. */
  dailyBalance(from: LocalDate, to: LocalDate): Map<LocalDate, Cents> {
    const result = new Map<LocalDate, Cents>()
    const events = this.pendingEvents()
    let projected = this.currentBalance()
    let eventIndex = 0
    for (let day = from; day <= to; day = addDays(day, 1)) {
      if (day < this.today) {
        result.set(day, this.balanceAt(day))
        continue
      }
      while (eventIndex < events.length && events[eventIndex].date <= day) {
        projected += events[eventIndex].signedAmount
        eventIndex++
      }
      result.set(day, projected)
    }
    return result
  }

  /**
   * Disponível para gastar no mês: saldo atual menos tudo o que ainda precisa ser pago até o fim do mês
   * (despesas pendentes, atrasadas e faturas em aberto). Receitas previstas não entram. Mês passado: null.
   */
  availableToSpend(month: YearMonth): Cents | null {
    const end = endOfMonth(month)
    if (end < this.today) return null
    return this.currentBalance() - this.committedUntil(end)
  }

  /** Tudo o que ainda precisa ser pago até a data, incluindo atrasos. Cada compromisso entra uma vez. */
  committedUntil(end: LocalDate): Cents {
    return this.pendingEvents()
      .filter((event) => event.signedAmount < 0 && event.date <= end)
      .reduce((total, event) => total - event.signedAmount, 0)
  }

  /** Despesa ou fatura a pagar mais próxima, pela data de vencimento. Atrasadas vêm primeiro. */
  nextDue(): Due | null {
    const dues: Due[] = []
    for (const tx of this.transactions) {
      if (!isCardPurchase(tx) && tx.kind === 'DESPESA' && tx.status === 'PENDENTE') {
        dues.push({ dueDate: tx.dueDate, amount: tx.amount, description: tx.description, transaction: tx, invoice: null })
      }
    }
    for (const card of this.cards) {
      for (const invoice of this.invoices(card)) {
        if (!invoice.payment && invoice.total > 0) {
          dues.push({
            dueDate: invoice.dueDate,
            amount: invoice.total,
            description: `Fatura ${card.name}`,
            transaction: null,
            invoice,
          })
        }
      }
    }
    // Em empate, fica o primeiro, como Stream.min do Java.
    return dues.reduce<Due | null>((best, due) => (best === null || due.dueDate < best.dueDate ? due : best), null)
  }

  // ---------------------------------------------------------------- contas

  /** Receitas ainda previstas para a conta no mês. Não fazem parte do saldo até serem recebidas. */
  expectedIncome(account: Account, month: YearMonth): Cents {
    return this.transactions
      .filter((tx) => tx.kind === 'RECEITA' && tx.status === 'PENDENTE' && tx.accountId === account.id)
      .filter((tx) => monthOf(tx.dueDate) === month)
      .reduce((total, tx) => total + tx.amount, 0)
  }

  /** Data da próxima receita prevista para a conta (atrasadas incluídas). */
  nextIncomeDate(account: Account): LocalDate | null {
    let next: LocalDate | null = null
    for (const tx of this.transactions) {
      if (tx.kind === 'RECEITA' && tx.status === 'PENDENTE' && tx.accountId === account.id) {
        if (next === null || tx.dueDate < next) next = tx.dueDate
      }
    }
    return next
  }

  /** Se algo já foi pago ou recebido pela conta: nesse caso ela não pode ser excluída, só arquivada. */
  hasMovements(account: Account): boolean {
    return (
      this.transactions.some((tx) => !isCardPurchase(tx) && tx.status === 'CONCLUIDA' && tx.accountId === account.id) ||
      this.payments.some((payment) => payment.accountId === account.id)
    )
  }

  /** Parcelas no cartão em faturas ainda não pagas depois do mês informado. */
  futureInstallments(card: Card, after: YearMonth): Cents {
    let total = 0
    for (const invoice of this.invoices(card)) {
      if (invoice.payment || invoice.month <= after) continue
      for (const tx of this.transactions) {
        if (tx.cardId === card.id && tx.installmentPlanId !== null && tx.invoiceMonth === invoice.month) {
          total += tx.amount
        }
      }
    }
    return total
  }

  // ---------------------------------------------------------------- resumo do mês

  /**
   * Resumo pelo mês de vencimento. Compras no cartão entram pelo valor da fatura que vence no mês, nunca
   * compra a compra, para não contar a mesma despesa duas vezes.
   */
  summary(month: YearMonth): MonthSummary {
    let incomeReceived = 0
    let incomeExpected = 0
    let expensesPaid = 0
    let expensesPending = 0
    let overdue = 0

    for (const tx of this.transactions) {
      if (isCardPurchase(tx)) continue
      const inMonth = monthOf(tx.dueDate) === month
      const done = tx.status === 'CONCLUIDA'
      if (tx.kind === 'RECEITA' && inMonth) {
        if (done) incomeReceived += tx.amount
        else incomeExpected += tx.amount
      } else if (tx.kind === 'DESPESA') {
        if (inMonth && done) expensesPaid += tx.amount
        else if (inMonth) expensesPending += tx.amount
        if (isOverdue(tx, this.today)) overdue += tx.amount
      }
    }
    for (const card of this.cards) {
      for (const invoice of this.invoices(card)) {
        const dueInMonth = monthOf(invoice.dueDate) === month
        if (dueInMonth && invoice.payment) expensesPaid += invoice.payment.amount
        else if (dueInMonth) expensesPending += invoice.total
        if (invoice.status === 'ATRASADA') overdue += invoice.total
      }
    }
    // Comprometido: tudo o que ainda precisa ser pago até o fim do mês, incluindo atrasos anteriores.
    const end = endOfMonth(month)
    const committed = end < this.today ? 0 : this.committedUntil(end)
    return { incomeReceived, incomeExpected, expensesPaid, expensesPending, committed, overdue }
  }

  // ---------------------------------------------------------------- auxiliares

  card(id: string | null): Card | undefined {
    return this.cards.find((card) => card.id === id)
  }

  private atLeastToday(date: LocalDate): LocalDate {
    return date < this.today ? this.today : date
  }
}
