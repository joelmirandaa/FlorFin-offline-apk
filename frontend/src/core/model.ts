/**
 * Registros do banco já convertidos para o app (centavos, datas ISO, booleanos de verdade).
 * Equivalem às entidades JPA da versão web, sem o user_id.
 */
import type { LocalDate, YearMonth } from './dates'
import type { Cents } from './money'

export type Kind = 'RECEITA' | 'DESPESA'
export type Frequency = 'UNICA' | 'SEMANAL' | 'QUINZENAL' | 'MENSAL' | 'ANUAL'
export type TransactionStatus = 'PENDENTE' | 'CONCLUIDA'
export type AccountType = 'CORRENTE' | 'POUPANCA' | 'DINHEIRO' | 'OUTRA'

/** Onde a compra parcelada foi feita: no cartão de crédito ou por outra forma. */
export type PaymentMethod = 'CARTAO' | 'BOLETO' | 'CARNE' | 'DEBITO' | 'OUTRO'

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['CARTAO', 'BOLETO', 'CARNE', 'DEBITO', 'OUTRO']
export const KINDS: readonly Kind[] = ['RECEITA', 'DESPESA']
export const FREQUENCIES: readonly Frequency[] = ['UNICA', 'SEMANAL', 'QUINZENAL', 'MENSAL', 'ANUAL']
export const ACCOUNT_TYPES: readonly AccountType[] = ['CORRENTE', 'POUPANCA', 'DINHEIRO', 'OUTRA']

export interface Category {
  id: string
  name: string
  kind: Kind
}

export interface Account {
  id: string
  name: string
  institution: string | null
  type: AccountType
  initialBalance: Cents
  balanceDate: LocalDate
  archived: boolean
  incomeDescription: string | null
  incomeAmount: Cents | null
  incomeFrequency: Frequency | null
  incomeFirstDate: LocalDate | null
  /** Liga as receitas previstas geradas pelo recebimento regular. Nulo quando não há recebimento regular. */
  incomeSeriesId: string | null
}

export interface Card {
  id: string
  name: string
  institution: string | null
  creditLimit: Cents
  closingDay: number
  dueDay: number
  paymentAccountId: string | null
  archived: boolean
}

/**
 * Receita ou despesa. Com cartão, é uma compra no cartão: não mexe no saldo das contas, entra na fatura
 * `invoiceMonth`, e só o pagamento da fatura sai da conta.
 */
export interface Transaction {
  id: string
  kind: Kind
  description: string
  amount: Cents
  /** Data prevista (receita), vencimento (despesa) ou data da compra (cartão). */
  dueDate: LocalDate
  status: TransactionStatus
  settledDate: LocalDate | null
  frequency: Frequency
  seriesId: string | null
  accountId: string | null
  cardId: string | null
  invoiceMonth: YearMonth | null
  categoryId: string | null
  installmentPlanId: string | null
  installmentNumber: number | null
  /** Cobrança mensal de uma assinatura no cartão. */
  subscriptionId: string | null
}

export interface InstallmentPlan {
  id: string
  kind: Kind
  description: string
  totalAmount: Cents
  installments: number
  firstDate: LocalDate
  frequency: Frequency
  accountId: string | null
  cardId: string | null
  categoryId: string | null
  /** Onde foi feita a compra. Nulo nas receitas parceladas. */
  paymentMethod: PaymentMethod | null
  createdAt: string
}

export type SubscriptionStatus = 'ATIVA' | 'PAUSADA' | 'CANCELADA'

/**
 * Assinatura no cartão. Gera uma compra por mês (no dia da cobrança), só quando o mês chega: as faturas futuras não
 * reservam limite. Pausada ou cancelada, para de gerar cobranças.
 */
export interface Subscription {
  id: string
  cardId: string
  name: string
  amount: Cents
  billingDay: number
  categoryId: string | null
  status: SubscriptionStatus
  /** Mês da primeira cobrança. */
  firstMonth: YearMonth
  /** Último mês já lançado na fatura; nulo antes da primeira cobrança. */
  lastChargedMonth: YearMonth | null
  createdAt: string
  canceledAt: string | null
}

/** Pagamento de uma fatura: o único momento em que compras no cartão saem do saldo de uma conta. */
export interface InvoicePayment {
  id: string
  cardId: string
  invoiceMonth: YearMonth
  amount: Cents
  paidDate: LocalDate
  accountId: string | null
}

export interface Profile {
  name: string
  tutorialCompletedAt: string | null
}

export function isCardPurchase(tx: Transaction): boolean {
  return tx.cardId !== null
}

export function isOverdue(tx: Transaction, today: LocalDate): boolean {
  return !isCardPurchase(tx) && tx.status === 'PENDENTE' && tx.dueDate < today
}

export function signed(kind: Kind, amount: Cents): Cents {
  return kind === 'RECEITA' ? amount : -amount
}

export function newId(): string {
  return crypto.randomUUID()
}

/** Ordenação de nomes como o banco da versão web: sem diferenciar maiúsculas e acentos de forma estranha. */
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

export function compareText(a: string, b: string): number {
  return collator.compare(a, b)
}
