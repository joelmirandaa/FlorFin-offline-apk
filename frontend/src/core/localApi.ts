/**
 * API local: recebe as mesmas chamadas que as telas faziam para o backend (método, caminho e corpo) e devolve o
 * mesmo JSON, com os valores em reais. Substitui os *Controller.java da versão web.
 * Na etapa 5, `lib/api.ts` passa a chamar `handleLocal` em vez de `fetch`.
 */
import { exportBackup, importBackup } from './backup'
import { AppLock } from './lock'
import type { Database } from '../db/database'
import {
  addMonthsToMonth,
  endOfMonth,
  firstDay,
  isValidDate,
  isValidMonth,
  type LocalDate,
  monthOf,
  todayLocal,
  type YearMonth,
} from './dates'
import { BadRequestError, BusinessError, LocalApiError, NotFoundError, ValidationError } from './errors'
import type { Invoice, Ledger } from './ledger'
import {
  ACCOUNT_TYPES,
  type Account,
  type AccountType,
  type Card,
  type Category,
  FREQUENCIES,
  type InstallmentPlan,
  isCardPurchase,
  isOverdue,
  KINDS,
  type Kind,
  PAYMENT_METHODS,
  type Profile,
  type Subscription,
  type Transaction,
} from './model'
import { type Cents, fromCents, hasValidDigits, toCents } from './money'
import { Repository } from './repository'
import {
  type AccountData,
  billingDate,
  type CardData,
  FinanceService,
  type IncomeData,
  type Scope,
  type SubscriptionData,
  type TransactionData,
} from './services'

// ---------------------------------------------------------------- leitura e validação do corpo

type Json = Record<string, unknown>

/** Lê o corpo da requisição acumulando os erros por campo, como o Bean Validation do Spring. */
class BodyReader {
  private readonly body: Json
  private readonly prefix: string
  readonly errors: Record<string, string>

  constructor(body: unknown, prefix = '', errors: Record<string, string> = {}) {
    if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body))) {
      throw new BadRequestError()
    }
    this.body = (body ?? {}) as Json
    this.prefix = prefix
    this.errors = errors
  }

  private fail(field: string, message: string): void {
    const key = this.prefix + field
    if (!(key in this.errors)) this.errors[key] = message
  }

  private raw(field: string): unknown {
    const value = this.body[field]
    return value === undefined ? null : value
  }

  nested(field: string): BodyReader | null {
    const value = this.raw(field)
    return value === null ? null : new BodyReader(value, `${this.prefix}${field}.`, this.errors)
  }

  text(field: string, opts: { required?: string; max: number; maxMessage?: string }): string | null {
    const value = this.raw(field)
    if (value === null) {
      if (opts.required) this.fail(field, opts.required)
      return null
    }
    if (typeof value !== 'string') throw new BadRequestError()
    if (opts.required && value.trim() === '') this.fail(field, opts.required)
    else if (value.length > opts.max) this.fail(field, opts.maxMessage ?? `Use até ${opts.max} caracteres.`)
    return value
  }

  money(field: string, opts: { required?: string; min?: Cents; minMessage?: string }): Cents | null {
    const value = this.raw(field)
    if (value === null) {
      if (opts.required) this.fail(field, opts.required)
      return null
    }
    const numeric = typeof value === 'string' ? Number(value) : value
    if (typeof numeric !== 'number' || !Number.isFinite(numeric) || (typeof value === 'string' && value.trim() === '')) {
      throw new BadRequestError()
    }
    const cents = toCents(numeric)
    if (opts.min !== undefined && numeric * 100 < opts.min - 1e-6) {
      this.fail(field, opts.minMessage as string)
    } else if (cents === null || !hasValidDigits(cents)) {
      this.fail(field, 'Valor inválido.')
    }
    return cents
  }

  int(field: string, opts: { required: string; min: number; max: number; minMessage: string; maxMessage: string }): number | null {
    const value = this.raw(field)
    if (value === null) {
      this.fail(field, opts.required)
      return null
    }
    if (typeof value !== 'number' || !Number.isInteger(value)) throw new BadRequestError()
    if (value < opts.min) this.fail(field, opts.minMessage)
    else if (value > opts.max) this.fail(field, opts.maxMessage)
    return value
  }

  date(field: string, required?: string): LocalDate | null {
    const value = this.raw(field)
    if (value === null) {
      if (required) this.fail(field, required)
      return null
    }
    if (!isValidDate(value)) throw new BadRequestError()
    return value
  }

  option<T extends string>(field: string, values: readonly T[], required?: string): T | null {
    const value = this.raw(field)
    if (value === null) {
      if (required) this.fail(field, required)
      return null
    }
    if (!values.includes(value as T)) throw new BadRequestError()
    return value as T
  }

  id(field: string): string | null {
    const value = this.raw(field)
    if (value === null || value === '') return null
    if (typeof value !== 'string') throw new BadRequestError()
    return value
  }

  bool(field: string): boolean {
    const value = this.raw(field)
    if (value === null) return false
    if (typeof value !== 'boolean') throw new BadRequestError()
    return value
  }

  /** Lança os erros acumulados, se houver. */
  check(): void {
    if (Object.keys(this.errors).length > 0) throw new ValidationError(this.errors)
  }
}

// ---------------------------------------------------------------- respostas (DTOs)

const reais = fromCents
const opt = <T>(value: T | null | undefined): T | undefined => value ?? undefined

type DisplayStatus = 'PREVISTA' | 'RECEBIDA' | 'PENDENTE' | 'PAGA' | 'ATRASADA' | 'NO_CARTAO'
const DISPLAY_STATUSES: readonly DisplayStatus[] = ['PREVISTA', 'RECEBIDA', 'PENDENTE', 'PAGA', 'ATRASADA', 'NO_CARTAO']

/** Situação mostrada ao usuário, derivada do tipo, do status e da data. */
export function displayStatus(tx: Transaction, today: LocalDate): DisplayStatus {
  if (isCardPurchase(tx)) return 'NO_CARTAO'
  const done = tx.status === 'CONCLUIDA'
  if (tx.kind === 'RECEITA') return done ? 'RECEBIDA' : 'PREVISTA'
  if (done) return 'PAGA'
  return isOverdue(tx, today) ? 'ATRASADA' : 'PENDENTE'
}

function transactionDto(tx: Transaction, today: LocalDate) {
  return {
    id: tx.id,
    kind: tx.kind,
    description: tx.description,
    amount: reais(tx.amount),
    date: tx.dueDate,
    status: displayStatus(tx, today),
    settledDate: opt(tx.settledDate),
    frequency: tx.frequency,
    seriesId: opt(tx.seriesId),
    accountId: opt(tx.accountId),
    cardId: opt(tx.cardId),
    invoiceMonth: opt(tx.invoiceMonth),
    categoryId: opt(tx.categoryId),
    installmentPlanId: opt(tx.installmentPlanId),
    installmentNumber: opt(tx.installmentNumber),
    subscriptionId: opt(tx.subscriptionId),
  }
}

function meDto(profile: Profile) {
  return { id: 'local', name: profile.name, email: '', tutorialCompleted: profile.tutorialCompletedAt !== null }
}

function categoryDto(c: Category) {
  return { id: c.id, name: c.name, kind: c.kind }
}

function accountDto(account: Account, ledger: Ledger) {
  return {
    id: account.id,
    name: account.name,
    institution: opt(account.institution),
    type: account.type,
    initialBalance: reais(account.initialBalance),
    balanceDate: account.balanceDate,
    balance: reais(ledger.accountBalance(account)),
    archived: account.archived,
    recurringIncome: account.incomeSeriesId
      ? {
          description: account.incomeDescription,
          amount: reais(account.incomeAmount as Cents),
          frequency: account.incomeFrequency,
          firstDate: account.incomeFirstDate,
        }
      : undefined,
    expectedIncome: reais(ledger.expectedIncome(account, monthOf(ledger.today))),
    nextIncomeDate: opt(ledger.nextIncomeDate(account)),
    hasMovements: ledger.hasMovements(account),
  }
}

function invoiceDto(invoice: Invoice) {
  return {
    month: invoice.month,
    closingDate: invoice.closingDate,
    dueDate: invoice.dueDate,
    total: reais(invoice.total),
    status: invoice.status,
    paidDate: opt(invoice.payment?.paidDate),
    paidFromAccountId: opt(invoice.payment?.accountId),
  }
}

function cardDto(card: Card, ledger: Ledger) {
  const current = ledger.currentInvoice(card)
  return {
    id: card.id,
    name: card.name,
    institution: opt(card.institution),
    creditLimit: reais(card.creditLimit),
    closingDay: card.closingDay,
    dueDay: card.dueDay,
    paymentAccountId: opt(card.paymentAccountId),
    archived: card.archived,
    availableLimit: reais(ledger.availableLimit(card)),
    currentInvoice: invoiceDto(current),
    futureInstallments: reais(ledger.futureInstallments(card, current.month)),
  }
}

/** No cartão, a parcela conta como paga quando a fatura em que ela está foi paga. */
function installmentPaid(tx: Transaction, ledger: Ledger): boolean {
  if (!isCardPurchase(tx)) return tx.status === 'CONCLUIDA'
  const card = ledger.card(tx.cardId)
  return !!card && tx.invoiceMonth !== null && ledger.invoice(card, tx.invoiceMonth).payment !== null
}

function scheduleOf(ledger: Ledger, plan: InstallmentPlan): Transaction[] {
  return ledger.transactions
    .filter((tx) => tx.installmentPlanId === plan.id)
    .sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0))
}

/**
 * A parcela já chegou: fora do cartão, quando a data dela passou; no cartão, quando ela está na fatura atual ou numa
 * anterior. É o "Parcela 3 de 10" mostrado no progresso.
 */
function installmentArrived(tx: Transaction, ledger: Ledger): boolean {
  if (!isCardPurchase(tx)) return tx.dueDate <= ledger.today
  const card = ledger.card(tx.cardId)
  return !!card && tx.invoiceMonth !== null && tx.invoiceMonth <= ledger.currentInvoice(card).month
}

function installmentDto(plan: InstallmentPlan, schedule: Transaction[], ledger: Ledger) {
  let paid = 0
  let arrived = 0
  let remainingAmount = 0
  let next: LocalDate | null = null
  for (const tx of schedule) {
    if (installmentArrived(tx, ledger)) arrived++
    if (installmentPaid(tx, ledger)) {
      paid++
    } else {
      remainingAmount += tx.amount
      next ??= tx.dueDate
    }
  }
  return {
    id: plan.id,
    kind: plan.kind,
    description: plan.description,
    totalAmount: reais(plan.totalAmount),
    installments: plan.installments,
    installmentAmount: reais(schedule[0]?.amount ?? 0),
    firstDate: plan.firstDate,
    lastDate: schedule.at(-1)?.dueDate ?? plan.firstDate,
    frequency: plan.frequency,
    accountId: opt(plan.accountId),
    cardId: opt(plan.cardId),
    categoryId: opt(plan.categoryId),
    paymentMethod: opt(plan.paymentMethod),
    paidCount: paid,
    /** Parcela atual (0 = ainda não começou). Parcelas pagas adiantado também contam. */
    currentNumber: Math.max(arrived, paid),
    remainingCount: schedule.length - paid,
    remainingAmount: reais(remainingAmount),
    nextDate: opt(next),
    finished: paid === schedule.length,
  }
}

/** Próxima cobrança de uma assinatura ativa: a deste mês, se ainda não aconteceu, ou a do mês seguinte ao último lançado. */
function nextCharge(subscription: Subscription, ledger: Ledger): LocalDate | null {
  if (subscription.status !== 'ATIVA') return null
  const upcoming = ledger.transactions
    .filter((tx) => tx.subscriptionId === subscription.id && tx.dueDate >= ledger.today)
    .map((tx) => tx.dueDate)
    .sort()[0]
  if (upcoming) return upcoming
  const month = subscription.lastChargedMonth === null
    ? subscription.firstMonth
    : addMonthsToMonth(subscription.lastChargedMonth, 1)
  return billingDate(month, subscription.billingDay)
}

function subscriptionDto(subscription: Subscription, ledger: Ledger) {
  return {
    id: subscription.id,
    cardId: subscription.cardId,
    cardName: opt(ledger.card(subscription.cardId)?.name),
    name: subscription.name,
    amount: reais(subscription.amount),
    billingDay: subscription.billingDay,
    categoryId: opt(subscription.categoryId),
    status: subscription.status,
    nextChargeDate: opt(nextCharge(subscription, ledger)),
    canceledAt: opt(subscription.canceledAt),
  }
}

// ---------------------------------------------------------------- leitura dos pedidos

function readSubscription(body: unknown): SubscriptionData {
  const r = new BodyReader(body)
  const day = { required: 'Informe o dia da cobrança.', min: 1, max: 31, minMessage: 'Use um dia de 1 a 31.', maxMessage: 'Use um dia de 1 a 31.' }
  const cardId = r.id('cardId')
  if (cardId === null) r.errors.cardId = 'Escolha o cartão.'
  const data = {
    cardId,
    name: r.text('name', { required: 'Informe o nome da assinatura.', max: 120 }),
    amount: r.money('amount', { required: 'Informe o valor mensal.', min: 1, minMessage: 'O valor precisa ser maior que zero.' }),
    billingDay: r.int('billingDay', day),
    categoryId: r.id('categoryId'),
  }
  r.check()
  return data as SubscriptionData
}

function readTransaction(body: unknown): TransactionData {
  const r = new BodyReader(body)
  const kind = r.option('kind', KINDS, 'Escolha receita ou despesa.')
  const description = r.text('description', { required: 'Informe a descrição.', max: 120 })
  const amount = r.money('amount', { required: 'Informe o valor.', min: 1, minMessage: 'O valor precisa ser maior que zero.' })
  const date = r.date('date', 'Informe a data.')
  const data = {
    categoryId: r.id('categoryId'),
    accountId: r.id('accountId'),
    cardId: r.id('cardId'),
    frequency: r.option('frequency', FREQUENCIES),
    settled: r.bool('settled'),
    settledDate: r.date('settledDate'),
  }
  r.check()
  return { kind: kind as Kind, description: description as string, amount: amount as Cents, date: date as LocalDate, ...data }
}

function readAccount(body: unknown, today: LocalDate): AccountData {
  const r = new BodyReader(body)
  const name = r.text('name', { required: 'Informe o nome.', max: 80 })
  const institution = r.text('institution', { max: 80 })
  const type = r.option('type', ACCOUNT_TYPES, 'Escolha o tipo.')
  const initialBalance = r.money('initialBalance', { required: 'Informe o saldo.' })
  // Sem data, o saldo informado vale a partir de hoje.
  const balanceDate = r.date('balanceDate')
  const incomeReader = r.nested('income')
  let income: IncomeData | null = null
  if (incomeReader) {
    income = {
      description: incomeReader.text('description', { max: 120 }),
      amount: incomeReader.money('amount', { min: 1, minMessage: 'O valor precisa ser maior que zero.' }),
      date: incomeReader.date('date'),
      recurring: incomeReader.bool('recurring'),
      frequency: incomeReader.option('frequency', FREQUENCIES),
    }
  }
  r.check()
  return {
    name: name as string,
    institution,
    type: type as AccountType,
    initialBalance: initialBalance as Cents,
    balanceDate: balanceDate ?? today,
    income,
  }
}

function readCard(body: unknown): CardData {
  const r = new BodyReader(body)
  const day = { required: 'Informe o dia.', min: 1, max: 31, minMessage: 'Use um dia de 1 a 31.', maxMessage: 'Use um dia de 1 a 31.' }
  const data = {
    name: r.text('name', { required: 'Informe o nome.', max: 80 }),
    institution: r.text('institution', { max: 80 }),
    creditLimit: r.money('creditLimit', { required: 'Informe o limite.', min: 0, minMessage: 'O limite não pode ser negativo.' }),
    closingDay: r.int('closingDay', day),
    dueDay: r.int('dueDay', day),
    paymentAccountId: r.id('paymentAccountId'),
  }
  r.check()
  return data as CardData
}

function readMonth(value: string | null | undefined, today: LocalDate): YearMonth {
  if (value === null || value === undefined || value.trim() === '') return monthOf(today)
  if (!isValidMonth(value)) throw new BusinessError('Mês inválido. Use o formato AAAA-MM.')
  return value
}

function readScope(params: URLSearchParams): Scope {
  const scope = params.get('scope') ?? 'ONE'
  if (scope !== 'ONE' && scope !== 'FOLLOWING') throw new BadRequestError()
  return scope
}

function queryDate(params: URLSearchParams, name: string): LocalDate | null {
  const value = params.get(name)
  if (value === null || value === '') return null
  if (!isValidDate(value)) throw new BadRequestError()
  return value
}

function queryOption<T extends string>(params: URLSearchParams, name: string, values: readonly T[]): T | null {
  const value = params.get(name)
  if (value === null || value === '') return null
  if (!values.includes(value as T)) throw new BadRequestError()
  return value as T
}

// ---------------------------------------------------------------- painel, calendário e relatórios

const MAX_REPORT_MONTHS = 36

interface CategoryTotal {
  categoryId?: string
  name: string
  total: number
}

/** Totais por categoria no período, pela data de cada lançamento (compras no cartão pela data da compra). */
function totalsByCategory(categories: Category[], ledger: Ledger, from: YearMonth, to: YearMonth, kind: Kind): CategoryTotal[] {
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const totals = new Map<string | null, Cents>()
  for (const tx of ledger.transactions) {
    const month = monthOf(tx.dueDate)
    if (tx.kind === kind && month >= from && month <= to) {
      totals.set(tx.categoryId, (totals.get(tx.categoryId) ?? 0) + tx.amount)
    }
  }
  return [...totals.entries()]
    .map(([categoryId, total]) => ({
      categoryId: opt(categoryId),
      name: categoryId === null ? 'Sem categoria' : (names.get(categoryId) ?? 'Sem categoria'),
      total,
    }))
    .sort((a, b) => b.total - a.total)
    .map((entry) => ({ ...entry, total: reais(entry.total) }))
}

/** Primeira fatura ainda não paga com valor; se não houver, a fatura atual. */
function nextInvoice(ledger: Ledger, card: Card): Invoice {
  return ledger.invoices(card).find((i) => !i.payment && i.total > 0) ?? ledger.currentInvoice(card)
}

function dashboard(ledger: Ledger, categories: Category[], month: YearMonth) {
  const today = ledger.today
  const end = endOfMonth(month)
  const overdue = ledger.transactions
    .filter((tx) => isOverdue(tx, today))
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
    .map((tx) => transactionDto(tx, today))

  const due = ledger.nextDue()
  const nextDue = due
    ? due.transaction
      ? {
          description: due.description,
          amount: reais(due.amount),
          dueDate: due.dueDate,
          status: displayStatus(due.transaction, today),
          transaction: transactionDto(due.transaction, today),
        }
      : {
          description: due.description,
          amount: reais(due.amount),
          dueDate: due.dueDate,
          status: due.invoice?.status,
          cardId: due.invoice?.card.id,
          invoiceMonth: due.invoice?.month,
        }
    : undefined

  const cards = ledger.cards
    .filter((card) => !card.archived)
    .map((card) => {
      const invoice = nextInvoice(ledger, card)
      return {
        cardId: card.id,
        cardName: card.name,
        creditLimit: reais(card.creditLimit),
        availableLimit: reais(ledger.availableLimit(card)),
        invoiceMonth: invoice.month,
        invoiceTotal: reais(invoice.total),
        invoiceDueDate: invoice.dueDate,
        invoiceStatus: invoice.status,
        futureInstallments: reais(ledger.futureInstallments(card, invoice.month)),
      }
    })

  const summary = ledger.summary(month)
  const available = ledger.availableToSpend(month)
  return {
    month,
    today,
    hasAccounts: ledger.accounts.length > 0,
    currentBalance: reais(ledger.currentBalance()),
    projectedEndOfMonth: reais(end < today ? ledger.balanceAt(end) : ledger.projectionAt(end)),
    availableToSpend: available === null ? undefined : reais(available),
    summary: {
      incomeReceived: reais(summary.incomeReceived),
      incomeExpected: reais(summary.incomeExpected),
      expensesPaid: reais(summary.expensesPaid),
      expensesPending: reais(summary.expensesPending),
      committed: reais(summary.committed),
      overdue: reais(summary.overdue),
    },
    nextDue,
    overdue,
    accounts: ledger.accounts.filter((a) => !a.archived).map((a) => accountDto(a, ledger)),
    cards,
    expensesByCategory: totalsByCategory(categories, ledger, month, month, 'DESPESA'),
  }
}

function calendar(ledger: Ledger, month: YearMonth) {
  const today = ledger.today
  const items = new Map<LocalDate, unknown[]>()
  const add = (date: LocalDate, item: unknown) => {
    const list = items.get(date) ?? []
    list.push(item)
    items.set(date, list)
  }
  for (const tx of ledger.transactions) {
    if (monthOf(tx.dueDate) !== month) continue
    add(tx.dueDate, {
      type: isCardPurchase(tx) ? 'COMPRA_CARTAO' : tx.kind,
      description: tx.description,
      amount: reais(tx.amount),
      status: displayStatus(tx, today),
      transactionId: tx.id,
      cardId: opt(tx.cardId),
      invoiceMonth: opt(tx.invoiceMonth),
    })
  }
  for (const card of ledger.cards) {
    for (const invoice of ledger.invoices(card)) {
      if (monthOf(invoice.dueDate) === month && invoice.total > 0) {
        add(invoice.dueDate, {
          type: 'FATURA',
          description: `Fatura ${card.name}`,
          amount: reais(invoice.total),
          status: invoice.status,
          cardId: card.id,
          invoiceMonth: invoice.month,
        })
      }
    }
  }
  const daily = ledger.dailyBalance(firstDay(month), endOfMonth(month))
  const days = [...daily.keys()].map((day) => ({
    date: day,
    balance: reais(daily.get(day) as Cents),
    projected: day >= today,
    items: items.get(day) ?? [],
  }))
  return { month, days }
}

function reports(ledger: Ledger, categories: Category[], start: YearMonth, end: YearMonth) {
  const today = ledger.today
  const months = []
  for (let month = start; month <= end; month = addMonthsToMonth(month, 1)) {
    const summary = ledger.summary(month)
    const last = endOfMonth(month)
    const projected = last >= today
    months.push({
      month,
      income: reais(summary.incomeReceived + summary.incomeExpected),
      incomeReceived: reais(summary.incomeReceived),
      expenses: reais(summary.expensesPaid + summary.expensesPending),
      expensesPaid: reais(summary.expensesPaid),
      balanceEnd: reais(projected ? ledger.projectionAt(last) : ledger.balanceAt(last)),
      projected,
    })
  }
  return {
    from: start,
    to: end,
    months,
    expensesByCategory: totalsByCategory(categories, ledger, start, end, 'DESPESA'),
    incomeByCategory: totalsByCategory(categories, ledger, start, end, 'RECEITA'),
  }
}

// ---------------------------------------------------------------- roteamento

type Handler = (ctx: {
  params: string[]
  query: URLSearchParams
  body: unknown
  service: FinanceService
  repo: Repository
  today: LocalDate
  lock: AppLock
}) => Promise<unknown>

const routes: Array<[method: string, pattern: RegExp, handler: Handler]> = []

function route(method: string, path: string, handler: Handler): void {
  routes.push([method, new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), handler])
}

// Perfil (sem login: um único usuário)
route('GET', '/api/auth/me', async ({ repo }) => meDto(await repo.profile()))
route('PATCH', '/api/auth/me', async ({ body, service }) => {
  const r = new BodyReader(body)
  const name = r.text('name', { required: 'Informe seu nome.', max: 120 })
  r.check()
  return meDto(await service.rename(name as string))
})
route('POST', '/api/auth/me/tutorial', async ({ service }) => meDto(await service.completeTutorial()))
// Substitui "excluir conta": apaga tudo o que está no aparelho.
route('DELETE', '/api/data', async ({ service }) => service.wipeAll())
// Backup: baixa todos os dados num arquivo e restaura a partir dele.
route('GET', '/api/backup', async ({ repo }) => exportBackup(repo.db))
route('POST', '/api/backup', async ({ repo, body }) => importBackup(repo.db, body))

// Bloqueio do app: PIN e digital.
const field = (body: unknown, name: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[name] : undefined
route('GET', '/api/lock', async ({ lock }) => lock.state())
route('PUT', '/api/lock/pin', async ({ lock, body }) => lock.setPin(field(body, 'pin'), field(body, 'currentPin')))
route('POST', '/api/lock/verify', async ({ lock, body }) => lock.verify(field(body, 'pin')))
route('PATCH', '/api/lock', async ({ lock, body }) => lock.setBiometric(field(body, 'biometric')))
route('DELETE', '/api/lock', async ({ lock, body }) => lock.disable(field(body, 'pin')))

// Categorias
route('GET', '/api/categories', async ({ repo }) => (await repo.categories()).map(categoryDto))
route('POST', '/api/categories', async ({ body, service }) => {
  const r = new BodyReader(body)
  const name = r.text('name', { required: 'Informe o nome.', max: 60 })
  const kind = r.option('kind', KINDS)
  r.check()
  if (kind === null) throw new BusinessError('Informe se a categoria é de receita ou despesa.')
  return categoryDto(await service.createCategory(name as string, kind))
})
route('PUT', '/api/categories/:id', async ({ params, body, service }) => {
  const r = new BodyReader(body)
  const name = r.text('name', { required: 'Informe o nome.', max: 60 })
  r.option('kind', KINDS)
  r.check()
  return categoryDto(await service.renameCategory(params[0], name as string))
})
route('DELETE', '/api/categories/:id', async ({ params, service }) => service.deleteCategory(params[0]))

// Contas
const withLedger = async (repo: Repository, today: LocalDate) => repo.ledger(today)
route('GET', '/api/accounts', async ({ repo, today }) => {
  const ledger = await withLedger(repo, today)
  return ledger.accounts.map((a) => accountDto(a, ledger))
})
route('POST', '/api/accounts', async ({ body, service, repo, today }) => {
  const account = await service.createAccount(readAccount(body, today))
  return accountDto(account, await withLedger(repo, today))
})
route('PUT', '/api/accounts/:id', async ({ params, body, service, repo, today }) => {
  const account = await service.updateAccount(params[0], readAccount(body, today))
  return accountDto(account, await withLedger(repo, today))
})
route('POST', '/api/accounts/:id/archive', async ({ params, service, repo, today }) =>
  accountDto(await service.setAccountArchived(params[0], true), await withLedger(repo, today)),
)
route('POST', '/api/accounts/:id/unarchive', async ({ params, service, repo, today }) =>
  accountDto(await service.setAccountArchived(params[0], false), await withLedger(repo, today)),
)
route('DELETE', '/api/accounts/:id', async ({ params, service }) => service.deleteAccount(params[0]))

// Cartões e faturas
route('GET', '/api/cards', async ({ repo, today }) => {
  const ledger = await withLedger(repo, today)
  return ledger.cards.map((c) => cardDto(c, ledger))
})
route('POST', '/api/cards', async ({ body, service, repo, today }) =>
  cardDto(await service.createCard(readCard(body)), await withLedger(repo, today)),
)
route('PUT', '/api/cards/:id', async ({ params, body, service, repo, today }) =>
  cardDto(await service.updateCard(params[0], readCard(body)), await withLedger(repo, today)),
)
route('POST', '/api/cards/:id/archive', async ({ params, service, repo, today }) =>
  cardDto(await service.setCardArchived(params[0], true), await withLedger(repo, today)),
)
route('POST', '/api/cards/:id/unarchive', async ({ params, service, repo, today }) =>
  cardDto(await service.setCardArchived(params[0], false), await withLedger(repo, today)),
)
route('DELETE', '/api/cards/:id', async ({ params, service }) => service.deleteCard(params[0]))
route('GET', '/api/cards/:id/invoices', async ({ params, service, repo, today }) => {
  const card = await service.requireCard(params[0])
  return (await withLedger(repo, today)).invoices(card).map(invoiceDto)
})
route('GET', '/api/cards/:id/invoices/:month', async ({ params, service, repo, today }) => {
  const card = await service.requireCard(params[0])
  const month = readMonth(params[1], today)
  const ledger = await withLedger(repo, today)
  const purchases = (await repo.cardInvoicePurchases(card.id, month)).map((tx) => transactionDto(tx, today))
  return {
    invoice: invoiceDto(ledger.invoice(card, month)),
    purchases,
    previousMonth: addMonthsToMonth(month, -1),
    nextMonth: addMonthsToMonth(month, 1),
  }
})
route('POST', '/api/cards/:id/invoices/:month/payment', async ({ params, body, service, repo, today }) => {
  const month = readMonth(params[1], today)
  const r = new BodyReader(body)
  const accountId = r.id('accountId')
  if (accountId === null) r.errors.accountId = 'Escolha a carteira.'
  const paidDate = r.date('paidDate', 'Informe a data.')
  r.check()
  await service.payInvoice(params[0], month, paidDate as LocalDate, accountId as string)
  return invoiceDto((await withLedger(repo, today)).invoice(await service.requireCard(params[0]), month))
})
route('DELETE', '/api/cards/:id/invoices/:month/payment', async ({ params, service, repo, today }) => {
  const month = readMonth(params[1], today)
  await service.undoInvoicePayment(params[0], month)
  return invoiceDto((await withLedger(repo, today)).invoice(await service.requireCard(params[0]), month))
})

// Lançamentos
route('GET', '/api/transactions', async ({ query, repo, today }) => {
  const current = monthOf(today)
  const start = queryDate(query, 'from') ?? firstDay(current)
  const end = queryDate(query, 'to') ?? endOfMonth(current)
  const kind = queryOption(query, 'kind', KINDS)
  const status = queryOption(query, 'status', DISPLAY_STATUSES)
  const categoryId = query.get('categoryId') || null
  const accountId = query.get('accountId') || null
  const cardId = query.get('cardId') || null
  const q = query.get('q')?.trim().toLowerCase() ?? ''
  return (await repo.transactionsBetween(start, end))
    .filter((tx) => kind === null || tx.kind === kind)
    .filter((tx) => categoryId === null || tx.categoryId === categoryId)
    .filter((tx) => accountId === null || tx.accountId === accountId)
    .filter((tx) => cardId === null || tx.cardId === cardId)
    .filter((tx) => q === '' || tx.description.toLowerCase().includes(q))
    .map((tx) => transactionDto(tx, today))
    .filter((dto) => status === null || dto.status === status)
})
route('GET', '/api/transactions/:id', async ({ params, service, today }) =>
  transactionDto(await service.requireTransaction(params[0]), today),
)
route('POST', '/api/transactions', async ({ body, service, today }) =>
  (await service.createTransaction(readTransaction(body))).map((tx) => transactionDto(tx, today)),
)
route('PUT', '/api/transactions/:id', async ({ params, query, body, service, today }) => {
  const scope = readScope(query)
  return transactionDto(await service.updateTransaction(params[0], readTransaction(body), scope), today)
})
route('DELETE', '/api/transactions/:id', async ({ params, query, service }) =>
  service.deleteTransaction(params[0], readScope(query)),
)
route('POST', '/api/transactions/:id/settle', async ({ params, body, service, today }) => {
  const r = new BodyReader(body)
  const date = r.date('date')
  const accountId = r.id('accountId')
  const amount = r.money('amount', { min: 1, minMessage: 'O valor precisa ser maior que zero.' })
  r.check()
  return transactionDto(await service.settleTransaction(params[0], date, accountId, amount), today)
})
route('POST', '/api/transactions/:id/reopen', async ({ params, service, today }) =>
  transactionDto(await service.reopenTransaction(params[0]), today),
)

// Parcelamentos
route('GET', '/api/installments', async ({ repo, today }) => {
  const ledger = await withLedger(repo, today)
  return (await repo.plans()).map((plan) => installmentDto(plan, scheduleOf(ledger, plan), ledger))
})
route('GET', '/api/installments/:id', async ({ params, service, repo, today }) => {
  const plan = await service.requirePlan(params[0])
  const ledger = await withLedger(repo, today)
  const schedule = scheduleOf(ledger, plan)
  return { plan: installmentDto(plan, schedule, ledger), schedule: schedule.map((tx) => transactionDto(tx, today)) }
})
route('POST', '/api/installments', async ({ body, service, repo, today }) => {
  const r = new BodyReader(body)
  const kind = r.option('kind', KINDS, 'Escolha receita ou despesa.')
  const description = r.text('description', { required: 'Informe a descrição.', max: 100 })
  // O usuário informa o valor da parcela e a quantidade; o total é parcela × quantidade.
  // `totalAmount` continua aceito para quem ainda manda o total (o valor é dividido entre as parcelas).
  const byInstallment = field(body, 'installmentAmount') !== undefined || field(body, 'totalAmount') === undefined
  const installmentAmount = byInstallment
    ? r.money('installmentAmount', { required: 'Informe o valor da parcela.', min: 1, minMessage: 'O valor da parcela precisa ser maior que zero.' })
    : null
  const totalAmount = byInstallment
    ? null
    : r.money('totalAmount', { required: 'Informe o valor total.', min: 2, minMessage: 'Valor muito baixo.' })
  const installments = r.int('installments', {
    required: 'Informe a quantidade.',
    min: 2,
    max: 120,
    minMessage: 'Use pelo menos 2 parcelas.',
    maxMessage: 'Use até 120 parcelas.',
  })
  const firstDate = r.date('firstDate', 'Informe a data da primeira parcela.')
  const rest = {
    frequency: r.option('frequency', FREQUENCIES),
    accountId: r.id('accountId'),
    cardId: r.id('cardId'),
    categoryId: r.id('categoryId'),
    paymentMethod: r.option('paymentMethod', PAYMENT_METHODS),
  }
  r.check()
  const count = installments as number
  const plan = await service.createInstallment({
    kind: kind as Kind,
    description: description as string,
    totalAmount: (byInstallment ? (installmentAmount as Cents) * count : totalAmount) as Cents,
    installments: count,
    firstDate: firstDate as LocalDate,
    ...rest,
  })
  const ledger = await withLedger(repo, today)
  return installmentDto(plan, scheduleOf(ledger, plan), ledger)
})
route('DELETE', '/api/installments/:id', async ({ params, service }) => service.deleteInstallment(params[0]))

// Assinaturas no cartão
const withSubscription = async (repo: Repository, today: LocalDate, subscription: Subscription) =>
  subscriptionDto(subscription, await withLedger(repo, today))
route('GET', '/api/subscriptions', async ({ repo, today }) => {
  const ledger = await withLedger(repo, today)
  return (await repo.subscriptions()).map((s) => subscriptionDto(s, ledger))
})
route('POST', '/api/subscriptions', async ({ body, service, repo, today }) =>
  withSubscription(repo, today, await service.createSubscription(readSubscription(body))),
)
route('PUT', '/api/subscriptions/:id', async ({ params, body, service, repo, today }) =>
  withSubscription(repo, today, await service.updateSubscription(params[0], readSubscription(body))),
)
route('POST', '/api/subscriptions/:id/pause', async ({ params, service, repo, today }) =>
  withSubscription(repo, today, await service.pauseSubscription(params[0])),
)
route('POST', '/api/subscriptions/:id/resume', async ({ params, service, repo, today }) =>
  withSubscription(repo, today, await service.resumeSubscription(params[0])),
)
route('POST', '/api/subscriptions/:id/cancel', async ({ params, service, repo, today }) =>
  withSubscription(repo, today, await service.cancelSubscription(params[0])),
)

// Painel, calendário e relatórios
route('GET', '/api/dashboard', async ({ query, repo, today }) => {
  const month = readMonth(query.get('month'), today)
  return dashboard(await withLedger(repo, today), await repo.categories(), month)
})
route('GET', '/api/calendar', async ({ query, repo, today }) => {
  const month = readMonth(query.get('month'), today)
  return calendar(await withLedger(repo, today), month)
})
route('GET', '/api/reports', async ({ query, repo, today }) => {
  const end = readMonth(query.get('to'), today)
  const fromParam = query.get('from')
  const start = fromParam === null || fromParam.trim() === '' ? addMonthsToMonth(end, -5) : readMonth(fromParam, today)
  if (start > end) throw new BusinessError('O início do período precisa ser antes do fim.')
  if (addMonthsToMonth(start, MAX_REPORT_MONTHS) < end) throw new BusinessError('Escolha um período de até 3 anos.')
  return reports(await withLedger(repo, today), await repo.categories(), start, end)
})

// ---------------------------------------------------------------- entrada

export interface LocalApiOptions {
  /** Data de hoje; trocável nos testes. */
  today?: () => LocalDate
  /** Relógio em milissegundos, para a espera do bloqueio; trocável nos testes. */
  now?: () => number
}

export function createLocalApi(db: Database, options: LocalApiOptions = {}) {
  const repo = new Repository(db)
  const todayFn = options.today ?? (() => todayLocal())
  const service = new FinanceService(repo, todayFn)
  const lock = new AppLock(db, options.now)

  /** Atende uma chamada como o backend fazia. Erros saem como LocalApiError (status, mensagem e campos). */
  return async function handleLocal(method: string, path: string, body?: unknown): Promise<unknown> {
    const url = new URL(path, 'http://florfin.local')
    const upper = method.toUpperCase()
    for (const [routeMethod, pattern, handler] of routes) {
      if (routeMethod !== upper) continue
      const match = pattern.exec(url.pathname)
      if (!match) continue
      try {
        // Cobranças de assinatura do mês entram antes de qualquer leitura (o bloqueio e o backup não mexem nisso).
        if (!/^\/api\/(lock|backup|data)(\/|$)/.test(url.pathname)) await service.syncSubscriptions()
        const params = match.slice(1).map(decodeURIComponent)
        return await handler({ params, query: url.searchParams, body, service, repo, today: todayFn(), lock })
      } catch (error) {
        throw toApiError(error)
      }
    }
    throw new NotFoundError('Recurso não encontrado.')
  }
}

function toApiError(error: unknown): LocalApiError {
  if (error instanceof LocalApiError) return error
  const message = error instanceof Error ? error.message : String(error)
  if (/constraint/i.test(message)) {
    console.warn('Violação de integridade:', message)
    return new LocalApiError(409, 'Não foi possível salvar porque os dados entram em conflito com um registro existente.')
  }
  console.error('Erro inesperado', error)
  return new LocalApiError(500, 'Algo deu errado do nosso lado. Tente de novo em instantes.')
}

export type LocalApi = ReturnType<typeof createLocalApi>
