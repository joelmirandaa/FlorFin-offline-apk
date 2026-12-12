import { ArrowDownLeft, ArrowUpRight, Trash2 } from 'lucide-react'
import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react'

import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Button, Field, Input, MoneyInput, Select, Tabs } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { moneyInput, parseMoneyInput, shortDate, today } from '../lib/format'
import { isDone } from '../lib/labels'
import { useAccounts, useCards, useCategories, useFinanceMutation } from '../lib/queries'
import type { Frequency, Kind, Transaction } from '../lib/types'
import { useDirty } from '../lib/back'
import { InstallmentForm, type InstallmentFormInitial } from './InstallmentForm'
import { SubscriptionForm, type SubscriptionFormInitial } from './SubscriptionForm'
import { DeleteDialog } from './TransactionList'

type Scope = 'ONE' | 'FOLLOWING'

interface OpenOptions {
  kind?: Kind
  editing?: Transaction
  /** Pré-seleciona a forma de pagamento: "account:<id>" ou "card:<id>". */
  paymentMethod?: string
}

const FormContext = createContext<(options?: OpenOptions) => void>(() => {})

/**
 * Abre o formulário de lançamento de qualquer tela: useTransactionForm()({ kind: 'DESPESA' }).
 * Sem tipo e sem lançamento para editar, pergunta antes se é despesa ou receita (botão "+").
 */
export function useTransactionForm() {
  return useContext(FormContext)
}

type State =
  | { view: 'closed'; key: number }
  | { view: 'chooser'; key: number; options: OpenOptions }
  | { view: 'form'; key: number; options: OpenOptions & { kind: Kind } }
  | { view: 'installment'; key: number; initial: InstallmentFormInitial }
  | { view: 'subscription'; key: number; initial: SubscriptionFormInitial }

/**
 * Tipo de compra no cartão. À vista é o lançamento comum; parcelada vira um parcelamento (um registro só, nas faturas
 * e na tela de parcelamentos); assinatura entra sozinha na fatura todo mês.
 */
type PurchaseType = 'AVISTA' | 'PARCELADA' | 'ASSINATURA'

export function TransactionFormProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ view: 'closed', key: 0 })

  function open(options: OpenOptions = {}) {
    const kind = options.editing?.kind ?? options.kind
    setState((s) =>
      kind ? { view: 'form', key: s.key + 1, options: { ...options, kind } } : { view: 'chooser', key: s.key + 1, options },
    )
  }

  const close = () => setState((s) => ({ view: 'closed', key: s.key }))

  return (
    <FormContext.Provider value={open}>
      {children}
      {state.view === 'chooser' && (
        <NewEntryChooser onClose={close} onChoose={(kind) => open({ ...state.options, kind })} />
      )}
      {state.view === 'form' && (
        <TransactionForm
          key={state.key}
          options={state.options}
          onClose={close}
          onSwitchToInstallment={(initial) => setState((s) => ({ view: 'installment', key: s.key + 1, initial }))}
          onSwitchToSubscription={(initial) => setState((s) => ({ view: 'subscription', key: s.key + 1, initial }))}
        />
      )}
      {state.view === 'installment' && <InstallmentForm key={state.key} initial={state.initial} onClose={close} />}
      {state.view === 'subscription' && <SubscriptionForm key={state.key} initial={state.initial} onClose={close} />}
    </FormContext.Provider>
  )
}

/** Escolha rápida do botão "+": adicionar despesa ou receita. */
function NewEntryChooser({ onClose, onChoose }: { onClose: () => void; onChoose: (kind: Kind) => void }) {
  const option = (kind: Kind, title: string, description: string, icon: ReactNode) => (
    <button
      type="button"
      onClick={() => onChoose(kind)}
      className="flex w-full items-center gap-4 rounded-cartao border border-line bg-surface p-4 text-left transition hover:-translate-y-0.5 hover:border-brand hover:shadow-card"
    >
      <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-selected">{icon}</span>
      <span className="min-w-0">
        <span className="block text-lg font-semibold">{title}</span>
        <span className="block text-sm text-ink-2">{description}</span>
      </span>
    </button>
  )
  return (
    <Modal open title="O que você quer adicionar?" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {option(
          'DESPESA',
          'Adicionar despesa',
          'Contas do mês, compras, assinaturas e parcelas.',
          <ArrowUpRight className="size-6 text-danger" aria-hidden="true" />,
        )}
        {option(
          'RECEITA',
          'Adicionar receita',
          'Dinheiro avulso que entrou: um Pix, um trabalho extra, uma venda.',
          <ArrowDownLeft className="size-6 text-success" aria-hidden="true" />,
        )}
      </div>
    </Modal>
  )
}

const expenseFrequencies: Frequency[] = ['UNICA', 'SEMANAL', 'MENSAL', 'ANUAL']
const repeatLabel: Record<Frequency, string> = {
  UNICA: 'Não se repete',
  SEMANAL: 'Semanal',
  QUINZENAL: 'Quinzenal (a cada 2 semanas)',
  MENSAL: 'Mensal',
  ANUAL: 'Anual',
}

function TransactionForm({
  options,
  onClose,
  onSwitchToInstallment,
  onSwitchToSubscription,
}: {
  options: OpenOptions & { kind: Kind }
  onClose: () => void
  onSwitchToInstallment: (initial: InstallmentFormInitial) => void
  onSwitchToSubscription: (initial: SubscriptionFormInitial) => void
}) {
  const editing = options.editing
  const kind = options.kind
  const income = kind === 'RECEITA'
  // Receita nova é sempre avulsa: já recebida, numa carteira, sem repetição. O salário fica na carteira.
  const oneOffIncome = income && !editing
  const toast = useToast()
  const categories = useCategories()
  const accounts = useAccounts()
  const cards = useCards()

  const activeAccounts = (accounts.data ?? []).filter((a) => !a.archived || a.id === editing?.accountId)
  const activeCards = (cards.data ?? []).filter((c) => !c.archived || c.id === editing?.cardId)

  const [description, setDescription] = useState(editing?.description ?? '')
  const [amount, setAmount] = useState(moneyInput(editing?.amount))
  const [date, setDate] = useState(editing?.date ?? today())
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '')
  const [paymentMethod, setPaymentMethod] = useState<string>(
    editing?.cardId
      ? `card:${editing.cardId}`
      : editing?.accountId
        ? `account:${editing.accountId}`
        : (options.paymentMethod ?? ''),
  )
  const [frequency, setFrequency] = useState<Frequency>('UNICA')
  const [settledChoice, setSettled] = useState(false)
  const settled = oneOffIncome || settledChoice
  // Na receita avulsa a carteira é obrigatória: sem escolha feita, sugere a primeira.
  const selectedMethod =
    oneOffIncome && !paymentMethod.startsWith('account:') && activeAccounts.length > 0
      ? `account:${activeAccounts[0].id}`
      : paymentMethod
  const [scope, setScope] = useState<Scope>('ONE')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const dirty = useDirty({ description, amount, date, categoryId, paymentMethod, frequency, settledChoice, scope })
  const isCard = paymentMethod.startsWith('card:')
  const isInstallment = Boolean(editing?.installmentPlanId)
  const editingDone = editing ? isDone(editing) : false
  const kindCategories = (categories.data ?? []).filter((c) => c.kind === kind)
  const settledAccount = editingDone ? accounts.data?.find((a) => a.id === editing?.accountId)?.name : undefined

  const mutation = useFinanceMutation<Record<string, unknown>, unknown>((body) =>
    editing
      ? api.put<Transaction>(`/api/transactions/${editing.id}?scope=${scope}`, body)
      : api.post<Transaction[]>('/api/transactions', body),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = parseMoneyInput(amount)
    const nextErrors: Record<string, string> = {}
    if (!description.trim()) {
      nextErrors.description = income ? 'Informe o nome da receita.' : 'Informe o nome da despesa.'
    }
    if (value === null || value <= 0) {
      nextErrors.amount = 'Informe um valor maior que zero.'
    }
    if (!date) {
      nextErrors.date = 'Informe a data.'
    }
    if ((settled || editingDone) && !selectedMethod.startsWith('account:')) {
      nextErrors.paymentMethod = income
        ? 'Escolha a carteira em que o valor entrou.'
        : 'Escolha a carteira de onde o valor saiu.'
    }
    if (oneOffIncome && date > today()) {
      nextErrors.date = 'Registre a receita quando o dinheiro entrar: a data não pode ser no futuro.'
    } else if (settled && date > today()) {
      nextErrors.date = 'Para marcar como já pago ou recebido, a data não pode ser no futuro.'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }
    setFormError(null)
    const [type, id] = selectedMethod.split(':')
    mutation.mutate(
      {
        kind,
        description: description.trim(),
        amount: value,
        date,
        categoryId: categoryId || null,
        accountId: type === 'account' ? id : null,
        cardId: type === 'card' ? id : null,
        // No cartão, o que se repete todo mês é assinatura (tipo de compra próprio).
        frequency: isCard && !editing ? 'UNICA' : frequency,
        settled,
        settledDate: settled ? date : null,
      },
      {
        onSuccess: () => {
          toast(
            editing
              ? 'Lançamento atualizado. Saldos e indicadores já foram recalculados.'
              : settled
                ? income
                  ? 'Receita registrada. O valor já entrou no saldo da carteira.'
                  : 'Despesa salva e paga. O saldo da carteira foi atualizado.'
                : income
                  ? 'Receita prevista salva. Ela entra no saldo quando você confirmar o recebimento.'
                  : frequency !== 'UNICA'
                    ? 'Despesa salva. Os próximos compromissos já aparecem nos meses seguintes.'
                    : 'Despesa salva. Ela já compromete o seu disponível para gastar.',
          )
          onClose()
        },
        onError: (error) => {
          if (error instanceof ApiError) {
            setErrors(error.fields)
            setFormError(error.message)
          }
        },
      },
    )
  }

  const title = editing ? (income ? 'Editar receita' : 'Editar despesa') : income ? 'Nova receita' : 'Nova despesa'

  return (
    <>
      <Modal
        open={!deleting}
        title={title}
        onClose={onClose}
        dirty={dirty}
        footer={
          <>
            {editing && (
              <Button
                variant="tertiary"
                className="!text-danger md:mr-auto"
                icon={<Trash2 className="size-4" />}
                onClick={() => setDeleting(true)}
              >
                {isInstallment ? 'Excluir parcelamento' : 'Excluir'}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" form="form-lancamento" loading={mutation.isPending} loadingText="Salvando…">
              Salvar
            </Button>
          </>
        }
      >
        <form id="form-lancamento" onSubmit={submit} noValidate className="flex flex-col gap-5">
          {formError && (
            <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
              {formError}
            </p>
          )}

          {!editing && isCard && (
            <Tabs<PurchaseType>
              label="Tipo de compra"
              value="AVISTA"
              onChange={(type) => {
                const cardId = paymentMethod.slice('card:'.length)
                const typedAmount = parseMoneyInput(amount) ?? undefined
                if (type === 'PARCELADA') {
                  // A compra parcelada é um parcelamento: um registro só, nas faturas e na tela de parcelamentos.
                  onSwitchToInstallment({ cardId, description, categoryId: categoryId || undefined, amount: typedAmount, date })
                } else if (type === 'ASSINATURA') {
                  onSwitchToSubscription({ cardId, name: description, amount: typedAmount, categoryId: categoryId || undefined })
                }
              }}
              options={[
                { value: 'AVISTA', label: 'À vista' },
                { value: 'PARCELADA', label: 'Parcelada' },
                { value: 'ASSINATURA', label: 'Assinatura' },
              ]}
            />
          )}

          {oneOffIncome && (
            <p className="rounded-botao bg-section px-4 py-3 text-sm text-ink-2">
              Use para dinheiro avulso que já entrou, como um Pix ou um trabalho extra. O valor soma no saldo da carteira
              escolhida. Salário e auxílio são configurados na própria carteira.
            </p>
          )}

          {editingDone && editing && (
            <p className="rounded-botao bg-section px-4 py-3 text-sm text-ink-2">
              {income ? 'Recebida' : 'Paga'}
              {editing.settledDate ? ` em ${shortDate(editing.settledDate)}` : ''}
              {settledAccount ? `, ${income ? 'na carteira' : 'com a carteira'} ${settledAccount}` : ''}. Mudar o valor ou a
              carteira ajusta o saldo automaticamente.
            </p>
          )}

          <Field label={income ? 'Nome da receita' : 'Nome da despesa'} error={errors.description}>
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={Boolean(errors.description)}
                value={description}
                maxLength={120}
                placeholder={income ? 'Ex.: Manutenção de computador' : 'Ex.: Internet'}
                onChange={(e) => setDescription(e.target.value)}
              />
            )}
          </Field>

          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Valor" error={errors.amount}>
              {(id, describedBy) => (
                <MoneyInput
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={Boolean(errors.amount)}
                  value={amount}
                  placeholder="0,00"
                  onChange={(e) => setAmount(e.target.value)}
                  onBlur={() => {
                    const parsed = parseMoneyInput(amount)
                    if (parsed !== null) {
                      setAmount(moneyInput(parsed))
                    }
                  }}
                />
              )}
            </Field>
            <Field
              label={isCard ? 'Data da compra' : income ? (settled ? 'Data em que você recebeu' : 'Data prevista') : 'Vencimento'}
              error={errors.date}
            >
              {(id, describedBy) => (
                <Input
                  id={id}
                  type="date"
                  aria-describedby={describedBy}
                  aria-invalid={Boolean(errors.date)}
                  value={date}
                  max={oneOffIncome ? today() : undefined}
                  onChange={(e) => setDate(e.target.value)}
                />
              )}
            </Field>
          </div>

          <Field label="Categoria" optional error={errors.categoryId}>
            {(id, describedBy) => (
              <Select id={id} aria-describedby={describedBy} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Sem categoria</option>
                {kindCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          <Field
            label={income ? 'Carteira onde o dinheiro entrou' : 'Forma de pagamento'}
            optional={!settled && !editingDone}
            error={errors.paymentMethod ?? errors.accountId ?? errors.cardId}
            help={
              isCard
                ? 'Compras no cartão entram na fatura e só saem da carteira quando a fatura for paga.'
                : activeAccounts.length === 0
                  ? 'Cadastre uma carteira em Carteiras para registrar onde o dinheiro entra e sai.'
                  : !income && paymentMethod.startsWith('account:') && !settled && !editingDone
                    ? 'Sugestão de carteira para o pagamento. Ao marcar como paga, você confirma de qual carteira saiu.'
                    : undefined
            }
          >
            {(id, describedBy) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                aria-invalid={Boolean(errors.paymentMethod)}
                value={selectedMethod}
                disabled={isInstallment}
                onChange={(e) => {
                  setPaymentMethod(e.target.value)
                  if (e.target.value.startsWith('card:')) {
                    setSettled(false)
                  }
                }}
              >
                {!editingDone && !oneOffIncome && <option value="">Definir depois</option>}
                {activeAccounts.length > 0 && (
                  <optgroup label="Carteiras">
                    {activeAccounts.map((account) => (
                      <option key={account.id} value={`account:${account.id}`}>
                        {account.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {!income && !editingDone && activeCards.length > 0 && (
                  <optgroup label="Cartões de crédito">
                    {activeCards.map((card) => (
                      <option key={card.id} value={`card:${card.id}`}>
                        {card.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Select>
            )}
          </Field>

          {!editing && !income && !isCard && (
            <Field
              label="Repetição"
              help={
                frequency !== 'UNICA'
                  ? 'Criamos os lançamentos dos próximos 12 meses. Cada um pode ser editado ou excluído depois.'
                  : undefined
              }
            >
              {(id, describedBy) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as Frequency)}
                >
                  {expenseFrequencies.map((value) => (
                    <option key={value} value={value}>
                      {repeatLabel[value]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}

          {!editing && !isCard && !income && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="size-5 accent-[var(--c-brand)]"
                checked={settledChoice}
                onChange={(e) => setSettled(e.target.checked)}
              />
              <span>
                {income ? 'Já recebi este valor' : 'Já paguei esta despesa'}
                {frequency !== 'UNICA' && <span className="text-ink-2"> (só a primeira)</span>}
              </span>
            </label>
          )}

          {editing?.seriesId && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Aplicar alterações em</legend>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="radio"
                  name="escopo"
                  className="size-5 accent-[var(--c-brand)]"
                  checked={scope === 'ONE'}
                  onChange={() => setScope('ONE')}
                />
                Só este lançamento
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="radio"
                  name="escopo"
                  className="size-5 accent-[var(--c-brand)]"
                  checked={scope === 'FOLLOWING'}
                  onChange={() => setScope('FOLLOWING')}
                />
                Este e os próximos ainda pendentes
              </label>
            </fieldset>
          )}
        </form>
      </Modal>
      {deleting && editing && <DeleteDialog tx={editing} onClose={() => setDeleting(false)} onDeleted={onClose} />}
    </>
  )
}
