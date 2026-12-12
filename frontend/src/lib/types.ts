export type Kind = 'RECEITA' | 'DESPESA'
export type Frequency = 'UNICA' | 'SEMANAL' | 'QUINZENAL' | 'MENSAL' | 'ANUAL'
export type DisplayStatus = 'PREVISTA' | 'RECEBIDA' | 'PENDENTE' | 'PAGA' | 'ATRASADA' | 'NO_CARTAO'
export type InvoiceStatus = 'ABERTA' | 'FECHADA' | 'PAGA' | 'ATRASADA'
export type AccountType = 'CORRENTE' | 'POUPANCA' | 'DINHEIRO' | 'OUTRA'
/** Onde a compra parcelada foi feita. */
export type PaymentMethod = 'CARTAO' | 'BOLETO' | 'CARNE' | 'DEBITO' | 'OUTRO'

export interface Me {
  id: string
  name: string
  email: string
  tutorialCompleted: boolean
}

export interface Category {
  id: string
  name: string
  kind: Kind
}

export interface Account {
  id: string
  name: string
  institution?: string
  type: AccountType
  initialBalance: number
  balanceDate: string
  balance: number
  archived: boolean
  /** Recebimento regular configurado (ex.: salário todo dia 5). */
  recurringIncome?: RecurringIncome
  /** Ainda previsto para entrar no mês atual. Não faz parte do saldo. */
  expectedIncome: number
  nextIncomeDate?: string
  /** Já tem pagamento ou recebimento confirmado: não pode ser excluída, só arquivada. */
  hasMovements: boolean
}

export interface RecurringIncome {
  description: string
  amount: number
  frequency: Frequency
  firstDate: string
}

export interface Invoice {
  month: string
  closingDate: string
  dueDate: string
  total: number
  status: InvoiceStatus
  paidDate?: string
  paidFromAccountId?: string
}

export interface Card {
  id: string
  name: string
  institution?: string
  creditLimit: number
  closingDay: number
  dueDay: number
  paymentAccountId?: string
  archived: boolean
  availableLimit: number
  currentInvoice: Invoice
  /** Parcelas em faturas depois da atual, ainda não pagas. */
  futureInstallments: number
}

export interface Transaction {
  id: string
  kind: Kind
  description: string
  amount: number
  date: string
  status: DisplayStatus
  settledDate?: string
  frequency: Frequency
  seriesId?: string
  accountId?: string
  cardId?: string
  invoiceMonth?: string
  categoryId?: string
  installmentPlanId?: string
  installmentNumber?: number
  /** Cobrança mensal de uma assinatura no cartão. */
  subscriptionId?: string
}

export type SubscriptionStatus = 'ATIVA' | 'PAUSADA' | 'CANCELADA'

export interface Subscription {
  id: string
  cardId: string
  cardName?: string
  name: string
  /** Valor mensal. */
  amount: number
  billingDay: number
  categoryId?: string
  status: SubscriptionStatus
  /** Próxima cobrança (só nas ativas). */
  nextChargeDate?: string
  canceledAt?: string
}

export interface InvoiceDetail {
  invoice: Invoice
  purchases: Transaction[]
  previousMonth: string
  nextMonth: string
}

export interface Installment {
  id: string
  kind: Kind
  description: string
  totalAmount: number
  installments: number
  installmentAmount: number
  firstDate: string
  lastDate: string
  frequency: Frequency
  accountId?: string
  cardId?: string
  categoryId?: string
  paymentMethod?: PaymentMethod
  paidCount: number
  /** Parcela atual, como em "Parcela 3 de 10". Zero quando a primeira ainda não chegou. */
  currentNumber: number
  /** Parcelas ainda não pagas. */
  remainingCount: number
  remainingAmount: number
  nextDate?: string
  finished: boolean
}

export interface InstallmentDetail {
  plan: Installment
  schedule: Transaction[]
}

export interface MonthSummary {
  incomeReceived: number
  incomeExpected: number
  expensesPaid: number
  expensesPending: number
  committed: number
  overdue: number
}

export interface NextDue {
  description: string
  amount: number
  dueDate: string
  status: DisplayStatus | InvoiceStatus
  transaction?: Transaction
  cardId?: string
  invoiceMonth?: string
}

export interface DashboardCard {
  cardId: string
  cardName: string
  creditLimit: number
  availableLimit: number
  invoiceMonth: string
  invoiceTotal: number
  invoiceDueDate: string
  invoiceStatus: InvoiceStatus
  futureInstallments: number
}

export interface CategoryTotal {
  categoryId?: string
  name: string
  total: number
}

export interface Dashboard {
  month: string
  today: string
  hasAccounts: boolean
  currentBalance: number
  projectedEndOfMonth: number
  availableToSpend?: number
  summary: MonthSummary
  nextDue?: NextDue
  overdue: Transaction[]
  accounts: Account[]
  cards: DashboardCard[]
  expensesByCategory: CategoryTotal[]
}

export interface CalendarItem {
  type: 'RECEITA' | 'DESPESA' | 'FATURA' | 'COMPRA_CARTAO'
  description: string
  amount: number
  status: string
  transactionId?: string
  cardId?: string
  invoiceMonth?: string
}

export interface CalendarDay {
  date: string
  balance?: number
  projected: boolean
  items: CalendarItem[]
}

export interface CalendarData {
  month: string
  days: CalendarDay[]
}

export interface MonthReport {
  month: string
  income: number
  incomeReceived: number
  expenses: number
  expensesPaid: number
  balanceEnd: number
  projected: boolean
}

export interface Report {
  from: string
  to: string
  months: MonthReport[]
  expensesByCategory: CategoryTotal[]
  incomeByCategory: CategoryTotal[]
}
