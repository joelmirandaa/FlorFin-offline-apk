/**
 * Leitura e gravação dos registros no SQLite, convertendo linhas do banco nos tipos do app (e de volta).
 * Faz o papel dos repositórios JPA da versão web.
 */
import type { Database, Row, SqlValue } from '../db/database'
import { Ledger } from './ledger'
import {
  type Account,
  type Card,
  type Category,
  compareText,
  type InstallmentPlan,
  type InvoicePayment,
  type Profile,
  type Subscription,
  type Transaction,
} from './model'

const str = (value: SqlValue): string => String(value)
const strOrNull = (value: SqlValue): string | null => (value === null ? null : String(value))
const num = (value: SqlValue): number => Number(value)
const numOrNull = (value: SqlValue): number | null => (value === null ? null : Number(value))
/** invoice_month é guardado como o primeiro dia do mês ('2026-12-01'), igual à versão web. */
const monthOrNull = (value: SqlValue): string | null => (value === null ? null : String(value).slice(0, 7))
const monthToDb = (month: string | null): string | null => (month === null ? null : `${month}-01`)
const bool = (value: boolean): number => (value ? 1 : 0)

function toCategory(row: Row): Category {
  return { id: str(row.id), name: str(row.name), kind: str(row.kind) as Category['kind'] }
}

function toAccount(row: Row): Account {
  return {
    id: str(row.id),
    name: str(row.name),
    institution: strOrNull(row.institution),
    type: str(row.type) as Account['type'],
    initialBalance: num(row.initial_balance),
    balanceDate: str(row.balance_date),
    archived: num(row.archived) === 1,
    incomeDescription: strOrNull(row.income_description),
    incomeAmount: numOrNull(row.income_amount),
    incomeFrequency: strOrNull(row.income_frequency) as Account['incomeFrequency'],
    incomeFirstDate: strOrNull(row.income_first_date),
    incomeSeriesId: strOrNull(row.income_series_id),
  }
}

function toCard(row: Row): Card {
  return {
    id: str(row.id),
    name: str(row.name),
    institution: strOrNull(row.institution),
    creditLimit: num(row.credit_limit),
    closingDay: num(row.closing_day),
    dueDay: num(row.due_day),
    paymentAccountId: strOrNull(row.payment_account_id),
    archived: num(row.archived) === 1,
  }
}

function toTransaction(row: Row): Transaction {
  return {
    id: str(row.id),
    kind: str(row.kind) as Transaction['kind'],
    description: str(row.description),
    amount: num(row.amount),
    dueDate: str(row.due_date),
    status: str(row.status) as Transaction['status'],
    settledDate: strOrNull(row.settled_date),
    frequency: str(row.frequency) as Transaction['frequency'],
    seriesId: strOrNull(row.series_id),
    accountId: strOrNull(row.account_id),
    cardId: strOrNull(row.card_id),
    invoiceMonth: monthOrNull(row.invoice_month),
    categoryId: strOrNull(row.category_id),
    installmentPlanId: strOrNull(row.installment_plan_id),
    installmentNumber: numOrNull(row.installment_number),
    subscriptionId: strOrNull(row.subscription_id ?? null),
  }
}

function toSubscription(row: Row): Subscription {
  return {
    id: str(row.id),
    cardId: str(row.card_id),
    name: str(row.name),
    amount: num(row.amount),
    billingDay: num(row.billing_day),
    categoryId: strOrNull(row.category_id),
    status: str(row.status) as Subscription['status'],
    firstMonth: str(row.first_month),
    lastChargedMonth: strOrNull(row.last_charged_month),
    createdAt: str(row.created_at),
    canceledAt: strOrNull(row.canceled_at),
  }
}

function toPlan(row: Row): InstallmentPlan {
  return {
    id: str(row.id),
    kind: str(row.kind) as InstallmentPlan['kind'],
    description: str(row.description),
    totalAmount: num(row.total_amount),
    installments: num(row.installments),
    firstDate: str(row.first_date),
    frequency: str(row.frequency) as InstallmentPlan['frequency'],
    accountId: strOrNull(row.account_id),
    cardId: strOrNull(row.card_id),
    categoryId: strOrNull(row.category_id),
    // Planos de backups antigos podem vir sem a forma: no cartão, ela só pode ser CARTAO.
    paymentMethod: (strOrNull(row.payment_method) ?? (row.card_id === null ? null : 'CARTAO')) as InstallmentPlan['paymentMethod'],
    createdAt: str(row.created_at),
  }
}

function toPayment(row: Row): InvoicePayment {
  return {
    id: str(row.id),
    cardId: str(row.card_id),
    invoiceMonth: monthOrNull(row.invoice_month) as string,
    amount: num(row.amount),
    paidDate: str(row.paid_date),
    accountId: strOrNull(row.account_id),
  }
}

const byName = <T extends { name: string }>(a: T, b: T) => compareText(a.name, b.name)

export class Repository {
  readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  // ---------------------------------------------------------------- perfil

  async profile(): Promise<Profile> {
    const [row] = await this.db.query('SELECT name, tutorial_completed_at FROM profile WHERE id = 1')
    return { name: str(row.name), tutorialCompletedAt: strOrNull(row.tutorial_completed_at) }
  }

  async saveProfile(profile: Profile): Promise<void> {
    await this.db.run('UPDATE profile SET name = ?, tutorial_completed_at = ? WHERE id = 1', [
      profile.name,
      profile.tutorialCompletedAt,
    ])
  }

  // ---------------------------------------------------------------- categorias

  async categories(): Promise<Category[]> {
    const rows = await this.db.query('SELECT * FROM categories')
    return rows.map(toCategory).sort((a, b) => a.kind.localeCompare(b.kind) || byName(a, b))
  }

  async category(id: string): Promise<Category | undefined> {
    const [row] = await this.db.query('SELECT * FROM categories WHERE id = ?', [id])
    return row && toCategory(row)
  }

  async insertCategory(c: Category): Promise<void> {
    await this.db.run('INSERT INTO categories (id, name, kind) VALUES (?, ?, ?)', [c.id, c.name, c.kind])
  }

  async updateCategory(c: Category): Promise<void> {
    await this.db.run('UPDATE categories SET name = ? WHERE id = ?', [c.name, c.id])
  }

  async deleteCategory(id: string): Promise<void> {
    await this.db.run('DELETE FROM categories WHERE id = ?', [id])
  }

  // ---------------------------------------------------------------- contas

  async accounts(): Promise<Account[]> {
    return (await this.db.query('SELECT * FROM accounts')).map(toAccount).sort(byName)
  }

  async account(id: string): Promise<Account | undefined> {
    const [row] = await this.db.query('SELECT * FROM accounts WHERE id = ?', [id])
    return row && toAccount(row)
  }

  async saveAccount(a: Account): Promise<void> {
    await this.db.run(
      `INSERT INTO accounts (id, name, institution, type, initial_balance, balance_date, archived, income_description,
         income_amount, income_frequency, income_first_date, income_series_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, institution = excluded.institution, type = excluded.type,
         initial_balance = excluded.initial_balance, balance_date = excluded.balance_date, archived = excluded.archived,
         income_description = excluded.income_description, income_amount = excluded.income_amount,
         income_frequency = excluded.income_frequency, income_first_date = excluded.income_first_date,
         income_series_id = excluded.income_series_id`,
      [
        a.id,
        a.name,
        a.institution,
        a.type,
        a.initialBalance,
        a.balanceDate,
        bool(a.archived),
        a.incomeDescription,
        a.incomeAmount,
        a.incomeFrequency,
        a.incomeFirstDate,
        a.incomeSeriesId,
      ],
    )
  }

  async deleteAccount(id: string): Promise<void> {
    await this.db.run('DELETE FROM accounts WHERE id = ?', [id])
  }

  // ---------------------------------------------------------------- cartões

  async cards(): Promise<Card[]> {
    return (await this.db.query('SELECT * FROM cards')).map(toCard).sort(byName)
  }

  async card(id: string): Promise<Card | undefined> {
    const [row] = await this.db.query('SELECT * FROM cards WHERE id = ?', [id])
    return row && toCard(row)
  }

  async saveCard(c: Card): Promise<void> {
    await this.db.run(
      `INSERT INTO cards (id, name, institution, credit_limit, closing_day, due_day, payment_account_id, archived)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, institution = excluded.institution,
         credit_limit = excluded.credit_limit, closing_day = excluded.closing_day, due_day = excluded.due_day,
         payment_account_id = excluded.payment_account_id, archived = excluded.archived`,
      [c.id, c.name, c.institution, c.creditLimit, c.closingDay, c.dueDay, c.paymentAccountId, bool(c.archived)],
    )
  }

  async deleteCard(id: string): Promise<void> {
    await this.db.run('DELETE FROM cards WHERE id = ?', [id])
  }

  // ---------------------------------------------------------------- lançamentos

  /** Todos os lançamentos, na ordem em que foram gravados. */
  async transactions(): Promise<Transaction[]> {
    return (await this.db.query('SELECT * FROM transactions ORDER BY rowid')).map(toTransaction)
  }

  async transaction(id: string): Promise<Transaction | undefined> {
    const [row] = await this.db.query('SELECT * FROM transactions WHERE id = ?', [id])
    return row && toTransaction(row)
  }

  async transactionsBetween(from: string, to: string): Promise<Transaction[]> {
    const rows = await this.db.query('SELECT * FROM transactions WHERE due_date BETWEEN ? AND ? ORDER BY rowid', [
      from,
      to,
    ])
    return rows
      .map(toTransaction)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || compareText(a.description, b.description))
  }

  async seriesFrom(seriesId: string, from: string): Promise<Transaction[]> {
    const rows = await this.db.query('SELECT * FROM transactions WHERE series_id = ? AND due_date >= ? ORDER BY rowid', [
      seriesId,
      from,
    ])
    return rows.map(toTransaction)
  }

  async series(seriesId: string): Promise<Transaction[]> {
    return (await this.db.query('SELECT * FROM transactions WHERE series_id = ? ORDER BY rowid', [seriesId])).map(
      toTransaction,
    )
  }

  async cardInvoicePurchases(cardId: string, month: string): Promise<Transaction[]> {
    const rows = await this.db.query(
      'SELECT * FROM transactions WHERE card_id = ? AND invoice_month = ? ORDER BY due_date, rowid',
      [cardId, monthToDb(month)],
    )
    return rows.map(toTransaction)
  }

  async hasSettledInAccount(accountId: string): Promise<boolean> {
    const rows = await this.db.query(
      "SELECT 1 FROM transactions WHERE account_id = ? AND status = 'CONCLUIDA' LIMIT 1",
      [accountId],
    )
    return rows.length > 0
  }

  async saveTransaction(t: Transaction): Promise<void> {
    await this.db.run(
      `INSERT INTO transactions (id, kind, description, amount, due_date, status, settled_date, frequency, series_id,
         account_id, card_id, invoice_month, category_id, installment_plan_id, installment_number, subscription_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET description = excluded.description, amount = excluded.amount,
         due_date = excluded.due_date, status = excluded.status, settled_date = excluded.settled_date,
         frequency = excluded.frequency, series_id = excluded.series_id, account_id = excluded.account_id,
         card_id = excluded.card_id, invoice_month = excluded.invoice_month, category_id = excluded.category_id,
         installment_plan_id = excluded.installment_plan_id, installment_number = excluded.installment_number,
         subscription_id = excluded.subscription_id`,
      [
        t.id,
        t.kind,
        t.description,
        t.amount,
        t.dueDate,
        t.status,
        t.settledDate,
        t.frequency,
        t.seriesId,
        t.accountId,
        t.cardId,
        monthToDb(t.invoiceMonth),
        t.categoryId,
        t.installmentPlanId,
        t.installmentNumber,
        t.subscriptionId,
      ],
    )
  }

  async deleteTransactions(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      await this.db.run('DELETE FROM transactions WHERE id = ?', [id])
    }
  }

  // ---------------------------------------------------------------- parcelamentos

  async plans(): Promise<InstallmentPlan[]> {
    // Mais recentes primeiro (pela primeira parcela), como findByUserIdOrderByFirstDateDesc.
    return (await this.db.query('SELECT * FROM installment_plans ORDER BY first_date DESC, rowid')).map(toPlan)
  }

  async plan(id: string): Promise<InstallmentPlan | undefined> {
    const [row] = await this.db.query('SELECT * FROM installment_plans WHERE id = ?', [id])
    return row && toPlan(row)
  }

  async insertPlan(p: InstallmentPlan): Promise<void> {
    await this.db.run(
      `INSERT INTO installment_plans (id, kind, description, total_amount, installments, first_date, frequency,
         account_id, card_id, category_id, payment_method, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.id,
        p.kind,
        p.description,
        p.totalAmount,
        p.installments,
        p.firstDate,
        p.frequency,
        p.accountId,
        p.cardId,
        p.categoryId,
        p.paymentMethod,
        p.createdAt,
      ],
    )
  }

  async deletePlan(id: string): Promise<void> {
    await this.db.run('DELETE FROM installment_plans WHERE id = ?', [id])
  }

  // ---------------------------------------------------------------- assinaturas

  async subscriptions(): Promise<Subscription[]> {
    return (await this.db.query('SELECT * FROM subscriptions ORDER BY rowid')).map(toSubscription)
  }

  async subscription(id: string): Promise<Subscription | undefined> {
    const [row] = await this.db.query('SELECT * FROM subscriptions WHERE id = ?', [id])
    return row && toSubscription(row)
  }

  async saveSubscription(s: Subscription): Promise<void> {
    await this.db.run(
      `INSERT INTO subscriptions (id, card_id, name, amount, billing_day, category_id, status, first_month,
         last_charged_month, created_at, canceled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET card_id = excluded.card_id, name = excluded.name, amount = excluded.amount,
         billing_day = excluded.billing_day, category_id = excluded.category_id, status = excluded.status,
         first_month = excluded.first_month, last_charged_month = excluded.last_charged_month,
         canceled_at = excluded.canceled_at`,
      [s.id, s.cardId, s.name, s.amount, s.billingDay, s.categoryId, s.status, s.firstMonth, s.lastChargedMonth,
        s.createdAt, s.canceledAt],
    )
  }

  /** Cobranças já lançadas de uma assinatura, da mais antiga para a mais nova. */
  async subscriptionCharges(subscriptionId: string): Promise<Transaction[]> {
    const rows = await this.db.query('SELECT * FROM transactions WHERE subscription_id = ? ORDER BY due_date, rowid', [
      subscriptionId,
    ])
    return rows.map(toTransaction)
  }

  // ---------------------------------------------------------------- faturas

  async payments(): Promise<InvoicePayment[]> {
    return (await this.db.query('SELECT * FROM invoice_payments ORDER BY rowid')).map(toPayment)
  }

  async payment(cardId: string, month: string): Promise<InvoicePayment | undefined> {
    const [row] = await this.db.query('SELECT * FROM invoice_payments WHERE card_id = ? AND invoice_month = ?', [
      cardId,
      monthToDb(month),
    ])
    return row && toPayment(row)
  }

  async hasPaymentFromAccount(accountId: string): Promise<boolean> {
    return (await this.db.query('SELECT 1 FROM invoice_payments WHERE account_id = ? LIMIT 1', [accountId])).length > 0
  }

  async insertPayment(p: InvoicePayment): Promise<void> {
    await this.db.run(
      'INSERT INTO invoice_payments (id, card_id, invoice_month, amount, paid_date, account_id) VALUES (?, ?, ?, ?, ?, ?)',
      [p.id, p.cardId, monthToDb(p.invoiceMonth), p.amount, p.paidDate, p.accountId],
    )
  }

  async deletePayment(id: string): Promise<void> {
    await this.db.run('DELETE FROM invoice_payments WHERE id = ?', [id])
  }

  // ---------------------------------------------------------------- motor de cálculo

  /** Carrega tudo para o motor de cálculo. Para um uso pessoal, calcular em memória é simples e confiável. */
  async ledger(today: string): Promise<Ledger> {
    const [accounts, cards, transactions, payments] = await Promise.all([
      this.accounts(),
      this.cards(),
      this.transactions(),
      this.payments(),
    ])
    return new Ledger(today, accounts, cards, transactions, payments)
  }
}
