/**
 * Regras de negócio que gravam no banco. Portado dos *Service.java da versão web (categorias, contas, cartões,
 * lançamentos e parcelamentos), sem o user_id: o app tem um único usuário.
 * Os valores chegam aqui já validados e em centavos (ver localApi.ts).
 */
import { addDays, addMonthsToMonth, atDay, lengthOfMonth, maxDate, monthOf, type LocalDate, type YearMonth } from './dates'
import { BusinessError, NotFoundError } from './errors'
import { cycleOf } from './ledger'
import {
  type Account,
  type AccountType,
  type Card,
  type Category,
  type Frequency,
  type InstallmentPlan,
  type InvoicePayment,
  isCardPurchase,
  type Kind,
  newId,
  type PaymentMethod,
  type Subscription,
  type Transaction,
} from './model'
import type { Cents } from './money'
import type { Repository } from './repository'
import { seedCategories } from '../db/schema'
import { occurrence, occurrences, splitInstallments } from './rules'

export type Scope = 'ONE' | 'FOLLOWING'

export interface TransactionData {
  kind: Kind
  description: string
  amount: Cents
  date: LocalDate
  categoryId: string | null
  accountId: string | null
  cardId: string | null
  frequency: Frequency | null
  settled: boolean
  settledDate: LocalDate | null
}

/** Recebimento previsto na conta. Com `recurring`, repete a partir de `date`; sem, é uma receita única. */
export interface IncomeData {
  description: string | null
  amount: Cents | null
  date: LocalDate | null
  recurring: boolean
  frequency: Frequency | null
}

export interface AccountData {
  name: string
  institution: string | null
  type: AccountType
  initialBalance: Cents
  balanceDate: LocalDate
  income: IncomeData | null
}

export interface CardData {
  name: string
  institution: string | null
  creditLimit: Cents
  closingDay: number
  dueDay: number
  paymentAccountId: string | null
}

export interface InstallmentData {
  kind: Kind
  description: string
  totalAmount: Cents
  installments: number
  firstDate: LocalDate
  frequency: Frequency | null
  accountId: string | null
  cardId: string | null
  categoryId: string | null
  /** Onde foi feita a compra. Com cartão é sempre CARTAO; nulo (sem cartão) vira OUTRO nas despesas. */
  paymentMethod: PaymentMethod | null
}

export interface SubscriptionData {
  cardId: string
  name: string
  amount: Cents
  billingDay: number
  categoryId: string | null
}

const BEGINNING = '1900-01-01'

function blankToNull(value: string | null): string | null {
  return value === null || value.trim() === '' ? null : value.trim()
}

export class FinanceService {
  readonly repo: Repository
  /** Data de hoje; trocável nos testes. */
  readonly today: () => LocalDate

  constructor(repo: Repository, today: () => LocalDate) {
    this.repo = repo
    this.today = today
  }

  private tx<T>(work: () => Promise<T>): Promise<T> {
    return this.repo.db.transaction(work)
  }

  // ---------------------------------------------------------------- referências (OwnedRefs)

  async requireAccount(id: string): Promise<Account> {
    const account = await this.repo.account(id)
    if (!account) throw new NotFoundError('Carteira não encontrada.')
    return account
  }

  async requireCard(id: string): Promise<Card> {
    const card = await this.repo.card(id)
    if (!card) throw new NotFoundError('Cartão não encontrado.')
    return card
  }

  private async optionalAccount(id: string | null): Promise<string | null> {
    return id === null ? null : (await this.requireAccount(id)).id
  }

  private async optionalCategory(id: string | null, kind: Kind): Promise<string | null> {
    if (id === null) return null
    const category = await this.requireCategory(id)
    if (category.kind !== kind) {
      throw new BusinessError(kind === 'RECEITA' ? 'Escolha uma categoria de receita.' : 'Escolha uma categoria de despesa.')
    }
    return category.id
  }

  // ---------------------------------------------------------------- perfil

  /**
   * Salva o nome. No primeiro uso (ainda sem nome e sem carteiras), cria também as carteiras padrão: o dinheiro em
   * espécie e a carteira onde cai o salário, zeradas. O usuário ajusta o saldo e o recebimento depois.
   */
  async rename(name: string) {
    return this.tx(async () => {
      const profile = await this.repo.profile()
      const firstUse = profile.name === '' && (await this.repo.accounts()).length === 0
      profile.name = name.trim()
      await this.repo.saveProfile(profile)
      if (firstUse) {
        const today = this.today()
        for (const [walletName, type] of DEFAULT_WALLETS) {
          await this.repo.saveAccount(
            applyAccount(emptyAccount(), { name: walletName, institution: null, type, initialBalance: 0 as Cents,
              balanceDate: today, income: null }),
          )
        }
      }
      return profile
    })
  }

  async completeTutorial() {
    return this.tx(async () => {
      const profile = await this.repo.profile()
      profile.tutorialCompletedAt ??= new Date().toISOString()
      await this.repo.saveProfile(profile)
      return profile
    })
  }

  // ---------------------------------------------------------------- categorias

  async requireCategory(id: string): Promise<Category> {
    const category = await this.repo.category(id)
    if (!category) throw new NotFoundError('Categoria não encontrada.')
    return category
  }

  async createCategory(name: string, kind: Kind): Promise<Category> {
    const category: Category = { id: newId(), name: name.trim(), kind }
    await this.repo.insertCategory(category)
    return category
  }

  async renameCategory(id: string, name: string): Promise<Category> {
    return this.tx(async () => {
      const category = await this.requireCategory(id)
      category.name = name.trim()
      await this.repo.updateCategory(category)
      return category
    })
  }

  async deleteCategory(id: string): Promise<void> {
    await this.tx(async () => {
      await this.requireCategory(id)
      await this.repo.deleteCategory(id)
    })
  }

  // ---------------------------------------------------------------- contas

  async createAccount(data: AccountData): Promise<Account> {
    return this.tx(async () => {
      const account = applyAccount(emptyAccount(), data)
      await this.repo.saveAccount(account)
      const income = data.income
      if (income) {
        validateIncome(account, income, true)
        if (income.recurring) {
          await this.startRecurringIncome(account, income, income.date as LocalDate)
        } else {
          await this.createIncomeSeries(account.id, null, incomeDescription(account, income), income.amount as Cents,
            'UNICA', income.date as LocalDate, income.date as LocalDate)
        }
      }
      return account
    })
  }

  /**
   * Atualiza a conta. O recebimento regular pode ser criado, alterado ou encerrado: as ocorrências futuras ainda
   * previstas são refeitas, e as já recebidas continuam no histórico.
   */
  async updateAccount(id: string, data: AccountData): Promise<Account> {
    return this.tx(async () => {
      const account = applyAccount(await this.requireAccount(id), data)
      const income = data.income
      const wantsRecurring = income !== null && income.recurring
      if (!wantsRecurring) {
        if (account.incomeSeriesId) {
          await this.deletePendingSeries(account.incomeSeriesId, this.today())
          clearIncome(account)
        }
        await this.repo.saveAccount(account)
        return account
      }
      if (sameIncome(account, income)) {
        await this.repo.saveAccount(account)
        return account
      }
      validateIncome(account, income, account.incomeSeriesId === null)
      let notBefore = income.date as LocalDate
      if (account.incomeSeriesId) {
        const seriesId = account.incomeSeriesId
        const today = this.today()
        await this.deletePendingSeries(seriesId, today)
        // Recomeça depois do que ficou da série (recebidos ou ainda atrasados), para não duplicar.
        const kept = await this.repo.series(seriesId)
        const lastKept = kept.reduce((max, t) => (t.dueDate > max ? t.dueDate : max), BEGINNING)
        notBefore = maxDate(income.date as LocalDate, today, addDays(lastKept, 1))
      }
      await this.startRecurringIncome(account, income, notBefore)
      return account
    })
  }

  async setAccountArchived(id: string, archived: boolean): Promise<Account> {
    return this.tx(async () => {
      const account = await this.requireAccount(id)
      account.archived = archived
      await this.repo.saveAccount(account)
      return account
    })
  }

  /** Exclui a conta só se nada foi pago ou recebido por ela; senão, o caminho é arquivar. */
  async deleteAccount(id: string): Promise<void> {
    await this.tx(async () => {
      const account = await this.requireAccount(id)
      if ((await this.repo.hasSettledInAccount(id)) || (await this.repo.hasPaymentFromAccount(id))) {
        throw new BusinessError(
          'Esta carteira já tem pagamentos ou recebimentos registrados. Para manter o histórico e os saldos corretos, ' +
            'arquive a carteira em vez de excluir.',
        )
      }
      if (account.incomeSeriesId) {
        await this.deletePendingSeries(account.incomeSeriesId, BEGINNING)
      }
      await this.repo.deleteAccount(id)
    })
  }

  private async startRecurringIncome(account: Account, income: IncomeData, notBefore: LocalDate): Promise<void> {
    const seriesId = account.incomeSeriesId ?? newId()
    const description = incomeDescription(account, income)
    account.incomeDescription = description
    account.incomeAmount = income.amount
    account.incomeFrequency = income.frequency
    account.incomeFirstDate = income.date
    account.incomeSeriesId = seriesId
    await this.repo.saveAccount(account)
    await this.createIncomeSeries(account.id, seriesId, description, income.amount as Cents,
      income.frequency as Frequency, income.date as LocalDate, notBefore)
  }

  // ---------------------------------------------------------------- cartões

  async createCard(data: CardData): Promise<Card> {
    return this.tx(async () => {
      const card = await this.applyCard(
        { id: newId(), name: '', institution: null, creditLimit: 0, closingDay: 1, dueDay: 1, paymentAccountId: null, archived: false },
        data,
      )
      await this.repo.saveCard(card)
      return card
    })
  }

  /** Mudar o fechamento vale só para compras novas: as já lançadas mantêm a fatura em que foram registradas. */
  async updateCard(id: string, data: CardData): Promise<Card> {
    return this.tx(async () => {
      const card = await this.applyCard(await this.requireCard(id), data)
      await this.repo.saveCard(card)
      return card
    })
  }

  async setCardArchived(id: string, archived: boolean): Promise<Card> {
    return this.tx(async () => {
      const card = await this.requireCard(id)
      card.archived = archived
      await this.repo.saveCard(card)
      return card
    })
  }

  async deleteCard(id: string): Promise<void> {
    await this.tx(async () => {
      await this.requireCard(id)
      await this.repo.deleteCard(id)
    })
  }

  /** Registra o pagamento da fatura inteira. A saída acontece na conta escolhida, na data informada. */
  async payInvoice(cardId: string, month: YearMonth, paidDate: LocalDate, accountId: string): Promise<InvoicePayment> {
    return this.tx(async () => {
      const card = await this.requireCard(cardId)
      const account = (await this.requireAccount(accountId)).id
      if (paidDate > this.today()) {
        throw new BusinessError('A data do pagamento não pode ser no futuro.')
      }
      if (await this.repo.payment(cardId, month)) {
        throw new BusinessError('Esta fatura já está paga.')
      }
      const invoice = (await this.repo.ledger(this.today())).invoice(card, month)
      if (invoice.total <= 0) {
        throw new BusinessError('Esta fatura não tem valor a pagar.')
      }
      const payment: InvoicePayment = { id: newId(), cardId, invoiceMonth: month, amount: invoice.total, paidDate, accountId: account }
      await this.repo.insertPayment(payment)
      return payment
    })
  }

  async undoInvoicePayment(cardId: string, month: YearMonth): Promise<void> {
    await this.tx(async () => {
      await this.requireCard(cardId)
      const payment = await this.repo.payment(cardId, month)
      if (!payment) throw new NotFoundError('Esta fatura não tem pagamento registrado.')
      await this.repo.deletePayment(payment.id)
    })
  }

  private async applyCard(card: Card, data: CardData): Promise<Card> {
    card.name = data.name.trim()
    card.institution = blankToNull(data.institution)
    card.creditLimit = data.creditLimit
    card.closingDay = data.closingDay
    card.dueDay = data.dueDay
    card.paymentAccountId = await this.optionalAccount(data.paymentAccountId)
    return card
  }

  // ---------------------------------------------------------------- lançamentos

  async requireTransaction(id: string): Promise<Transaction> {
    const tx = await this.repo.transaction(id)
    if (!tx) throw new NotFoundError('Lançamento não encontrado.')
    return tx
  }

  /** Cria um lançamento. Recorrente gera as ocorrências até o horizonte (12 meses; anual, 3 anos), com o mesmo seriesId. */
  async createTransaction(data: TransactionData): Promise<Transaction[]> {
    return this.tx(async () => {
      const frequency = data.frequency ?? 'UNICA'
      const card = data.cardId === null ? null : await this.requireCard(data.cardId)
      if (card && data.kind !== 'DESPESA') throw new BusinessError('Só despesas podem ser lançadas no cartão.')
      if (card && data.settled) throw new BusinessError('Compras no cartão são pagas pela fatura.')
      const categoryId = await this.optionalCategory(data.categoryId, data.kind)
      const accountId = await this.optionalAccount(data.accountId)
      if (data.kind === 'RECEITA') requireOneOffIncome(accountId, frequency, data.settled)
      if (data.settled && accountId === null) throw new BusinessError('Escolha a carteira em que o valor entrou ou saiu.')
      const settledDate = data.settledDate ?? this.today()
      if (data.settled) this.requireNotFuture(settledDate)

      const seriesId = frequency === 'UNICA' ? null : newId()
      const created: Transaction[] = []
      for (let i = 0; i < occurrences(frequency); i++) {
        const tx = newTransaction(data.kind)
        tx.description = data.description.trim()
        tx.amount = data.amount
        tx.dueDate = occurrence(frequency, data.date, i)
        tx.frequency = frequency
        tx.seriesId = seriesId
        tx.categoryId = categoryId
        if (card) {
          tx.cardId = card.id
          tx.invoiceMonth = cycleOf(card).invoiceFor(tx.dueDate)
        } else {
          tx.accountId = accountId
        }
        if (i === 0 && data.settled) settle(tx, settledDate, accountId)
        await this.repo.saveTransaction(tx)
        created.push(tx)
      }
      return created
    })
  }

  /**
   * Atualiza um lançamento. Com FOLLOWING, descrição, valor, categoria, conta e cartão valem também para as próximas
   * ocorrências ainda pendentes; a data muda só neste lançamento.
   */
  async updateTransaction(id: string, data: TransactionData, scope: Scope): Promise<Transaction> {
    return this.tx(async () => {
      const tx = await this.requireTransaction(id)
      if (tx.kind !== data.kind) {
        throw new BusinessError('Não é possível transformar uma receita em despesa. Exclua e crie de novo.')
      }
      const card = data.cardId === null ? null : await this.requireCard(data.cardId)
      if (tx.subscriptionId !== null) throw new BusinessError(SUBSCRIPTION_CHARGE)
      if (tx.installmentPlanId !== null && tx.cardId !== data.cardId) {
        throw new BusinessError('Para mudar o cartão de um parcelamento, exclua e cadastre de novo.')
      }
      if (card && tx.status === 'CONCLUIDA') throw new BusinessError('Reabra o lançamento antes de movê-lo para um cartão.')
      const categoryId = await this.optionalCategory(data.categoryId, data.kind)
      const accountId = await this.optionalAccount(data.accountId)
      if (!card && accountId === null && tx.status === 'CONCLUIDA') {
        // Um lançamento concluído sem conta sumiria do saldo sem estorno visível.
        throw new BusinessError(
          tx.kind === 'RECEITA'
            ? 'Esta receita já foi recebida: escolha a conta em que o valor entrou.'
            : 'Esta despesa já foi paga: escolha a conta de onde o valor saiu.',
        )
      }

      tx.dueDate = data.date
      const targets = [tx]
      if (scope === 'FOLLOWING' && tx.seriesId) {
        for (const other of await this.repo.seriesFrom(tx.seriesId, tx.dueDate)) {
          if (other.id !== tx.id && other.status === 'PENDENTE') targets.push(other)
        }
      }
      for (const target of targets) {
        target.description = data.description.trim()
        target.amount = data.amount
        target.categoryId = categoryId
        if (card) {
          target.cardId = card.id
          target.accountId = null
          target.invoiceMonth = cycleOf(card).invoiceFor(target.dueDate)
        } else {
          target.cardId = null
          target.invoiceMonth = null
          target.accountId = accountId
        }
        await this.repo.saveTransaction(target)
      }
      return tx
    })
  }

  async deleteTransaction(id: string, scope: Scope): Promise<void> {
    await this.tx(async () => {
      const tx = await this.requireTransaction(id)
      if (tx.installmentPlanId !== null) {
        throw new BusinessError('Esta é uma parcela. Para excluir, use a tela de parcelamentos.')
      }
      if (tx.subscriptionId !== null) throw new BusinessError(SUBSCRIPTION_CHARGE)
      // Excluir um concluído desfaz o efeito no saldo: o saldo é calculado a partir dos lançamentos.
      await this.repo.deleteTransactions([tx.id])
      if (scope === 'FOLLOWING' && tx.seriesId) {
        // Das próximas, só as pendentes saem: o que já foi pago ou recebido é histórico.
        await this.deletePendingSeries(tx.seriesId, tx.dueDate)
      }
    })
  }

  /** Série de receitas previstas do recebimento regular de uma conta. Só entram no saldo quando confirmadas. */
  async createIncomeSeries(accountId: string, seriesId: string | null, description: string, amount: Cents,
    frequency: Frequency, firstDate: LocalDate, notBefore: LocalDate): Promise<Transaction[]> {
    // As datas partem sempre da primeira ocorrência (todo dia 31 volta ao 31 nos meses longos);
    // notBefore pula as que já existem ou já passaram.
    let start = 0
    while (frequency !== 'UNICA' && occurrence(frequency, firstDate, start) < notBefore) start++
    const created: Transaction[] = []
    for (let i = start; i < start + occurrences(frequency); i++) {
      const tx = newTransaction('RECEITA')
      tx.description = description
      tx.amount = amount
      tx.dueDate = occurrence(frequency, firstDate, i)
      tx.frequency = frequency
      tx.seriesId = seriesId
      tx.accountId = accountId
      await this.repo.saveTransaction(tx)
      created.push(tx)
    }
    return created
  }

  /** Exclui as ocorrências ainda pendentes de uma série a partir da data. As concluídas ficam no histórico. */
  async deletePendingSeries(seriesId: string, from: LocalDate): Promise<void> {
    const pending = (await this.repo.seriesFrom(seriesId, from)).filter((t) => t.status === 'PENDENTE')
    await this.repo.deleteTransactions(pending.map((t) => t.id))
  }

  /** Marca como paga (despesa) ou recebida (receita). O valor efetivo pode ser diferente do previsto. */
  async settleTransaction(id: string, date: LocalDate | null, accountId: string | null, amount: Cents | null): Promise<Transaction> {
    return this.tx(async () => {
      const tx = await this.requireTransaction(id)
      if (isCardPurchase(tx)) throw new BusinessError('Compras no cartão são pagas pela fatura.')
      if (tx.status === 'CONCLUIDA') {
        throw new BusinessError(
          tx.kind === 'RECEITA' ? 'Esta receita já foi marcada como recebida.' : 'Esta despesa já foi marcada como paga.',
        )
      }
      const chosen = accountId ?? tx.accountId
      if (chosen === null) throw new BusinessError('Escolha a carteira em que o valor entrou ou saiu.')
      const account = (await this.requireAccount(chosen)).id
      if (amount !== null) tx.amount = amount
      const settledDate = date ?? this.today()
      this.requireNotFuture(settledDate)
      settle(tx, settledDate, account)
      await this.repo.saveTransaction(tx)
      return tx
    })
  }

  async reopenTransaction(id: string): Promise<Transaction> {
    return this.tx(async () => {
      const tx = await this.requireTransaction(id)
      if (tx.status !== 'CONCLUIDA') throw new BusinessError('Este lançamento ainda está pendente.')
      tx.status = 'PENDENTE'
      tx.settledDate = null
      await this.repo.saveTransaction(tx)
      return tx
    })
  }

  /** Pagamento e recebimento registram algo que já aconteceu: a data não pode ser no futuro. */
  private requireNotFuture(date: LocalDate): void {
    if (date > this.today()) {
      throw new BusinessError('A data não pode ser no futuro. Marque como pago ou recebido quando acontecer.')
    }
  }

  // ---------------------------------------------------------------- parcelamentos

  async requirePlan(id: string): Promise<InstallmentPlan> {
    const plan = await this.repo.plan(id)
    if (!plan) throw new NotFoundError('Parcelamento não encontrado.')
    return plan
  }

  /**
   * Cria o parcelamento e uma movimentação por parcela. É o único registro da compra: no cartão, as parcelas são as
   * compras da fatura (a primeira na fatura da data da compra, cada seguinte na do mês seguinte), sem lançamento à
   * parte. O total ocupa o limite até as faturas serem pagas.
   */
  async createInstallment(data: InstallmentData): Promise<InstallmentPlan> {
    return this.tx(async () => {
      const frequency = data.frequency ?? 'MENSAL'
      if (frequency === 'UNICA') throw new BusinessError('Escolha a frequência das parcelas.')
      const card = data.cardId === null ? null : await this.requireCard(data.cardId)
      if (card && data.kind !== 'DESPESA') throw new BusinessError('Só despesas podem ser parceladas no cartão.')
      if (card && frequency !== 'MENSAL') throw new BusinessError('No cartão, as parcelas são sempre mensais.')
      if (!card && data.paymentMethod === 'CARTAO') throw new BusinessError('Escolha em qual cartão a compra foi feita.')
      if (card && data.paymentMethod !== null && data.paymentMethod !== 'CARTAO') {
        throw new BusinessError('Compra no cartão: a forma de pagamento é o próprio cartão.')
      }
      const paymentMethod: PaymentMethod | null = card ? 'CARTAO' : data.kind === 'DESPESA' ? (data.paymentMethod ?? 'OUTRO') : null
      const accountId = card ? null : await this.optionalAccount(data.accountId)
      const categoryId = await this.optionalCategory(data.categoryId, data.kind)

      const plan: InstallmentPlan = {
        id: newId(),
        kind: data.kind,
        description: data.description.trim(),
        totalAmount: data.totalAmount,
        installments: data.installments,
        firstDate: data.firstDate,
        frequency,
        accountId,
        cardId: card?.id ?? null,
        categoryId,
        paymentMethod,
        createdAt: new Date().toISOString(),
      }
      await this.repo.insertPlan(plan)

      const values = splitInstallments(data.totalAmount, data.installments)
      const firstInvoice = card ? cycleOf(card).invoiceFor(data.firstDate) : null
      for (let i = 0; i < data.installments; i++) {
        const tx = newTransaction(data.kind)
        tx.description = `${plan.description} (${i + 1}/${data.installments})`
        tx.amount = values[i]
        tx.dueDate = occurrence(frequency, data.firstDate, i)
        tx.categoryId = categoryId
        tx.installmentPlanId = plan.id
        tx.installmentNumber = i + 1
        if (card && firstInvoice) {
          tx.cardId = card.id
          tx.invoiceMonth = addMonthsToMonth(firstInvoice, i)
        } else {
          tx.accountId = accountId
        }
        await this.repo.saveTransaction(tx)
      }
      return plan
    })
  }

  /** Exclui o parcelamento e todas as parcelas, inclusive as já pagas. */
  async deleteInstallment(id: string): Promise<void> {
    await this.tx(async () => {
      await this.requirePlan(id)
      await this.repo.deletePlan(id)
    })
  }

  // ---------------------------------------------------------------- assinaturas

  async requireSubscription(id: string): Promise<Subscription> {
    const subscription = await this.repo.subscription(id)
    if (!subscription) throw new NotFoundError('Assinatura não encontrada.')
    return subscription
  }

  /**
   * Cadastra a assinatura. A primeira cobrança é a próxima data de cobrança a partir de hoje: se o dia já passou neste
   * mês, começa no mês que vem (a deste mês, se houve, já está na fatura). Lança logo a cobrança se ela é deste mês.
   */
  async createSubscription(data: SubscriptionData): Promise<Subscription> {
    return this.tx(async () => {
      const card = await this.requireCard(data.cardId)
      const categoryId = await this.optionalCategory(data.categoryId, 'DESPESA')
      const today = this.today()
      const month = monthOf(today)
      const subscription: Subscription = {
        id: newId(),
        cardId: card.id,
        name: data.name.trim(),
        amount: data.amount,
        billingDay: data.billingDay,
        categoryId,
        status: 'ATIVA',
        firstMonth: billingDate(month, data.billingDay) >= today ? month : addMonthsToMonth(month, 1),
        lastChargedMonth: null,
        createdAt: new Date().toISOString(),
        canceledAt: null,
      }
      await this.repo.saveSubscription(subscription)
      await this.chargeSubscription(subscription)
      return subscription
    })
  }

  /**
   * Reajuste ou correção. Valem para as cobranças que ainda não aconteceram (data de hoje em diante, em fatura não
   * paga) e para os próximos meses; as já cobradas ficam como foram.
   */
  async updateSubscription(id: string, data: SubscriptionData): Promise<Subscription> {
    return this.tx(async () => {
      const subscription = await this.requireSubscription(id)
      if (subscription.status === 'CANCELADA') throw new BusinessError('Esta assinatura foi cancelada.')
      if (data.cardId !== subscription.cardId) {
        throw new BusinessError('Para trocar o cartão, cancele esta assinatura e cadastre de novo no outro cartão.')
      }
      const card = await this.requireCard(subscription.cardId)
      subscription.name = data.name.trim()
      subscription.amount = data.amount
      subscription.billingDay = data.billingDay
      subscription.categoryId = await this.optionalCategory(data.categoryId, 'DESPESA')
      await this.repo.saveSubscription(subscription)
      for (const charge of await this.upcomingCharges(subscription)) {
        charge.description = subscription.name
        charge.amount = subscription.amount
        charge.categoryId = subscription.categoryId
        charge.dueDate = billingDate(monthOf(charge.dueDate), subscription.billingDay)
        charge.invoiceMonth = cycleOf(card).invoiceFor(charge.dueDate)
        await this.repo.saveTransaction(charge)
      }
      return subscription
    })
  }

  /** Pausa: a cobrança deste mês que ainda não aconteceu sai da fatura, e os próximos meses não são lançados. */
  async pauseSubscription(id: string): Promise<Subscription> {
    return this.tx(async () => {
      const subscription = await this.requireSubscription(id)
      if (subscription.status !== 'ATIVA') throw new BusinessError('Só assinaturas ativas podem ser pausadas.')
      subscription.status = 'PAUSADA'
      await this.stopCharging(subscription)
      return subscription
    })
  }

  /** Retoma a partir deste mês. Os meses em que ficou pausada não são cobrados. */
  async resumeSubscription(id: string): Promise<Subscription> {
    return this.tx(async () => {
      const subscription = await this.requireSubscription(id)
      if (subscription.status !== 'PAUSADA') throw new BusinessError('Só assinaturas pausadas podem ser retomadas.')
      subscription.status = 'ATIVA'
      const previous = addMonthsToMonth(monthOf(this.today()), -1)
      subscription.lastChargedMonth = laterMonth(
        subscription.lastChargedMonth ?? addMonthsToMonth(subscription.firstMonth, -1),
        previous,
      )
      await this.repo.saveSubscription(subscription)
      await this.chargeSubscription(subscription)
      return subscription
    })
  }

  /** Cancela de vez: para de entrar nas faturas seguintes. As cobranças já feitas continuam nas faturas delas. */
  async cancelSubscription(id: string): Promise<Subscription> {
    return this.tx(async () => {
      const subscription = await this.requireSubscription(id)
      if (subscription.status === 'CANCELADA') throw new BusinessError('Esta assinatura já foi cancelada.')
      subscription.status = 'CANCELADA'
      subscription.canceledAt = this.today()
      await this.stopCharging(subscription)
      return subscription
    })
  }

  /**
   * Lança na fatura as cobranças das assinaturas ativas até o mês atual. Roda sempre que o app consulta os dados:
   * assim cada mês entra sozinho quando chega, mesmo que o app fique dias sem ser aberto.
   */
  async syncSubscriptions(): Promise<void> {
    const month = monthOf(this.today())
    const due = (await this.repo.subscriptions()).filter(
      (s) => s.status === 'ATIVA' && (s.lastChargedMonth === null || s.lastChargedMonth < month) && s.firstMonth <= month,
    )
    if (due.length === 0) return
    await this.tx(async () => {
      for (const subscription of due) await this.chargeSubscription(subscription)
    })
  }

  private async chargeSubscription(subscription: Subscription): Promise<void> {
    if (subscription.status !== 'ATIVA') return
    const card = await this.repo.card(subscription.cardId)
    if (!card) return
    const current = monthOf(this.today())
    let month = subscription.lastChargedMonth === null
      ? subscription.firstMonth
      : addMonthsToMonth(subscription.lastChargedMonth, 1)
    let changed = false
    for (; month <= current; month = addMonthsToMonth(month, 1)) {
      const tx = newTransaction('DESPESA')
      tx.description = subscription.name
      tx.amount = subscription.amount
      tx.dueDate = billingDate(month, subscription.billingDay)
      tx.frequency = 'MENSAL'
      tx.categoryId = subscription.categoryId
      tx.cardId = card.id
      tx.invoiceMonth = cycleOf(card).invoiceFor(tx.dueDate)
      tx.subscriptionId = subscription.id
      await this.repo.saveTransaction(tx)
      subscription.lastChargedMonth = month
      changed = true
    }
    if (changed) await this.repo.saveSubscription(subscription)
  }

  /** Cobranças lançadas que ainda não aconteceram: data de hoje em diante, em fatura ainda não paga. */
  private async upcomingCharges(subscription: Subscription): Promise<Transaction[]> {
    const today = this.today()
    const result: Transaction[] = []
    for (const charge of await this.repo.subscriptionCharges(subscription.id)) {
      if (charge.dueDate < today || charge.invoiceMonth === null) continue
      if (await this.repo.payment(subscription.cardId, charge.invoiceMonth)) continue
      result.push(charge)
    }
    return result
  }

  /** Tira das faturas as cobranças que ainda não aconteceram e marca o último mês realmente cobrado. */
  private async stopCharging(subscription: Subscription): Promise<void> {
    const upcoming = await this.upcomingCharges(subscription)
    // Hoje é o dia da cobrança: ela já aconteceu e fica.
    const removed = upcoming.filter((charge) => charge.dueDate > this.today())
    await this.repo.deleteTransactions(removed.map((charge) => charge.id))
    const kept = (await this.repo.subscriptionCharges(subscription.id)).at(-1)
    subscription.lastChargedMonth = kept ? monthOf(kept.dueDate) : null
    await this.repo.saveSubscription(subscription)
  }

  // ---------------------------------------------------------------- dados do aparelho

  /** Apaga todos os dados e volta o app ao estado de recém-instalado (com as categorias padrão e sem bloqueio). */
  async wipeAll(): Promise<void> {
    await this.tx(async () => {
      await this.repo.db.exec(`
        DELETE FROM invoice_payments;
        DELETE FROM transactions;
        DELETE FROM subscriptions;
        DELETE FROM installment_plans;
        DELETE FROM cards;
        DELETE FROM accounts;
        DELETE FROM categories;
        UPDATE profile SET name = '', tutorial_completed_at = NULL;
        UPDATE app_lock SET pin_hash = NULL, pin_salt = NULL, biometric = 0, failed_attempts = 0, locked_until = NULL;
        ${seedCategories()}
      `)
    })
  }
}

// ---------------------------------------------------------------- auxiliares

function newTransaction(kind: Kind): Transaction {
  return {
    id: newId(),
    kind,
    description: '',
    amount: 0,
    dueDate: '',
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

/** Data da cobrança da assinatura no mês (dia 31 em fevereiro vira o último dia). */
export function billingDate(month: YearMonth, billingDay: number): LocalDate {
  return atDay(month, Math.min(billingDay, lengthOfMonth(month)))
}

function laterMonth(a: YearMonth, b: YearMonth): YearMonth {
  return a > b ? a : b
}

const SUBSCRIPTION_CHARGE =
  'Esta é a cobrança de uma assinatura. Para mudar o valor, pausar ou cancelar, use a tela de assinaturas.'

/** Carteiras com que todo usuário começa. */
const DEFAULT_WALLETS: [string, AccountType][] = [
  ['Dinheiro em espécie', 'DINHEIRO'],
  ['Salário', 'CORRENTE'],
]

/**
 * Receita lançada à mão é sempre avulsa (um Pix, um trabalho extra): registrada quando o dinheiro entra, numa carteira,
 * sem repetição. O que entra regularmente (salário, auxílio) é configurado na carteira.
 */
function requireOneOffIncome(accountId: string | null, frequency: Frequency, settled: boolean): void {
  if (accountId === null) throw new BusinessError('Escolha a carteira em que o dinheiro entrou.')
  if (frequency !== 'UNICA') {
    throw new BusinessError(
      'Receitas avulsas não se repetem. Para um valor regular, como salário ou auxílio, configure o recebimento na carteira.',
    )
  }
  if (!settled) throw new BusinessError('Registre a receita quando o dinheiro entrar, com a data em que você recebeu.')
}

function settle(tx: Transaction, date: LocalDate, accountId: string | null): void {
  tx.status = 'CONCLUIDA'
  tx.settledDate = date
  tx.accountId = accountId
}

function emptyAccount(): Account {
  return {
    id: newId(),
    name: '',
    institution: null,
    type: 'OUTRA',
    initialBalance: 0,
    balanceDate: BEGINNING,
    archived: false,
    incomeDescription: null,
    incomeAmount: null,
    incomeFrequency: null,
    incomeFirstDate: null,
    incomeSeriesId: null,
  }
}

function applyAccount(account: Account, data: AccountData): Account {
  account.name = data.name.trim()
  account.institution = blankToNull(data.institution)
  account.type = data.type
  account.initialBalance = data.initialBalance
  account.balanceDate = data.balanceDate
  return account
}

function clearIncome(account: Account): void {
  account.incomeDescription = null
  account.incomeAmount = null
  account.incomeFrequency = null
  account.incomeFirstDate = null
  account.incomeSeriesId = null
}

function validateIncome(account: Account, income: IncomeData, checkBalanceDate: boolean): void {
  if (income.amount === null || income.amount <= 0) throw new BusinessError('Informe o valor do recebimento.')
  if (income.date === null) throw new BusinessError('Informe a data do recebimento.')
  if (income.recurring && (income.frequency === null || income.frequency === 'UNICA' || income.frequency === 'ANUAL')) {
    throw new BusinessError('Escolha se o recebimento é semanal, quinzenal ou mensal.')
  }
  if (checkBalanceDate && income.date < account.balanceDate) {
    throw new BusinessError('O próximo recebimento precisa ser de hoje em diante: o que já entrou está no saldo atual.')
  }
}

function sameIncome(account: Account, income: IncomeData): boolean {
  return (
    account.incomeSeriesId !== null &&
    account.incomeDescription === incomeDescription(account, income) &&
    account.incomeAmount === income.amount &&
    account.incomeFrequency === income.frequency &&
    account.incomeFirstDate === income.date
  )
}

function incomeDescription(account: Account, income: IncomeData): string {
  const text = income.description === null || income.description.trim() === ''
    ? account.name // sem descrição, o recebimento leva o nome da carteira (ex.: "Salário")
    : income.description.trim()
  return text.length > 120 ? text.slice(0, 120) : text
}
