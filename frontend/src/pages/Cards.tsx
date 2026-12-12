import { ArrowLeft, ChevronLeft, ChevronRight, CreditCard, Layers, Pencil, Plus, Repeat, Trash2, Undo2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { ConfirmDialog, Modal } from '../components/Modal'
import { InvoiceBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Money,
  MoneyInput,
  PageHeader,
  Panel,
  Select,
  Skeleton,
} from '../components/ui'
import { useTransactionForm } from '../features/TransactionForm'
import { api, ApiError } from '../lib/api'
import { useDirty, useGoBack } from '../lib/back'
import { moneyInput, monthLabel, parseMoneyInput, shortDate, today } from '../lib/format'
import { useAccounts, useCards, useCategories, useFinanceMutation, useInvoice, useSubscriptions } from '../lib/queries'
import type { Card } from '../lib/types'

/** Cartão visual: nome, instituição e barra de limite usado. */
function CardVisual({ card }: { card: Card }) {
  const used = Math.max(card.creditLimit - card.availableLimit, 0)
  const percent = card.creditLimit > 0 ? Math.min((used / card.creditLimit) * 100, 100) : 0
  return (
    <div className="brilho-cobre flex flex-col gap-5 rounded-cartao p-5 text-creme shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{card.name}</p>
          {card.institution && <p className="text-sm text-creme/75">{card.institution}</p>}
        </div>
        <CreditCard className="size-6 shrink-0 text-pessego" aria-hidden="true" />
      </div>
      <div>
        <div className="mb-1.5 flex justify-between text-xs text-creme/80">
          <span>Limite usado</span>
          <span>
            Disponível <Money value={card.availableLimit} className="font-semibold text-creme" />
          </span>
        </div>
        <div
          className="h-2 rounded-full bg-creme/15"
          role="meter"
          aria-label="Limite usado"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        >
          <div className="gradiente-marca h-2 rounded-full" style={{ width: `${percent}%` }} />
        </div>
        <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-creme/80">
          <span>
            Limite total <Money value={card.creditLimit} />
          </span>
          {card.futureInstallments > 0 && (
            <span>
              Parcelas futuras (já descontadas) <Money value={card.futureInstallments} />
            </span>
          )}
        </p>
      </div>
    </div>
  )
}

export function CardsPage() {
  const cards = useCards()
  const [formOpen, setFormOpen] = useState(false)
  const list = cards.data ?? []

  return (
    <div>
      <PageHeader
        title="Cartões"
        description="Limite, faturas e compras de cada cartão de crédito."
        actions={
          <Button icon={<Plus className="size-5" />} onClick={() => setFormOpen(true)}>
            Novo cartão
          </Button>
        }
      />
      {cards.isPending && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 2 }, (_, i) => (
            <Skeleton key={i} className="h-64 rounded-cartao" />
          ))}
        </div>
      )}
      {cards.isError && <ErrorState error={cards.error} onRetry={() => cards.refetch()} />}
      {cards.isSuccess && list.length === 0 && (
        <EmptyState
          title="Nenhum cartão cadastrado"
          description="Cadastre seu cartão com o limite e os dias de fechamento e vencimento. A FlorFin monta as faturas para você."
          action={
            <Button icon={<Plus className="size-5" />} onClick={() => setFormOpen(true)}>
              Cadastrar cartão
            </Button>
          }
        />
      )}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((card) => (
          <li key={card.id}>
            <Link
              to={`/cartoes/${card.id}`}
              className="flex flex-col gap-3 rounded-cartao transition hover:-translate-y-0.5 focus-visible:outline-offset-4"
            >
              <CardVisual card={card} />
              <div className="flex items-center justify-between rounded-cartao border border-line bg-surface px-4 py-3">
                <div>
                  <p className="text-sm text-ink-2">Fatura de {monthLabel(card.currentInvoice.month).toLowerCase()}</p>
                  <p className="text-xs text-ink-2">
                    Fecha {shortDate(card.currentInvoice.closingDate)} · vence {shortDate(card.currentInvoice.dueDate)}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Money value={card.currentInvoice.total} className="font-semibold" />
                  <InvoiceBadge status={card.currentInvoice.status} />
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {formOpen && <CardForm card={null} onClose={() => setFormOpen(false)} />}
    </div>
  )
}

export function CardDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const goBack = useGoBack()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const cards = useCards()
  const card = cards.data?.find((c) => c.id === id)
  const month = params.get('fatura') ?? card?.currentInvoice.month ?? ''
  const invoice = useInvoice(id, month)
  const categories = useCategories()
  const accounts = useAccounts()
  const openForm = useTransactionForm()
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const undo = useFinanceMutation(() => api.delete(`/api/cards/${id}/invoices/${month}/payment`))
  const remove = useFinanceMutation(() => api.delete(`/api/cards/${id}`))

  if (cards.isPending) {
    return <Skeleton className="h-96 rounded-cartao" />
  }
  if (!card) {
    return (
      <EmptyState
        title="Cartão não encontrado"
        action={
          <Link to="/cartoes" className="font-semibold text-accent hover:underline">
            Voltar para cartões
          </Link>
        }
      />
    )
  }

  const detail = invoice.data
  const paidAccount = accounts.data?.find((a) => a.id === detail?.invoice.paidFromAccountId)?.name

  return (
    <div>
      {/* Mesmo comportamento do voltar do Android: volta para a tela anterior (sem histórico, para Cartões). */}
      <button
        type="button"
        onClick={() => goBack('/cartoes')}
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar
      </button>
      <PageHeader
        title={card.name}
        description={`Fecha todo dia ${card.closingDay} · vence todo dia ${card.dueDay}`}
        actions={
          <>
            <IconButton label="Editar cartão" onClick={() => setEditing(true)}>
              <Pencil className="size-5" />
            </IconButton>
            <IconButton label="Excluir cartão" onClick={() => setDeleting(true)}>
              <Trash2 className="size-5" />
            </IconButton>
            <Button
              icon={<Plus className="size-5" />}
              onClick={() => openForm({ kind: 'DESPESA', paymentMethod: `card:${card.id}` })}
            >
              Nova compra
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-3 lg:col-span-1">
          <CardVisual card={card} />
          <CardSubscriptions cardId={card.id} />
        </div>

        <Panel className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <IconButton
              label="Fatura anterior"
              disabled={!detail}
              onClick={() => detail && setParams({ fatura: detail.previousMonth }, { replace: true })}
            >
              <ChevronLeft className="size-5" />
            </IconButton>
            <h2 className="text-center text-lg font-semibold" aria-live="polite">
              Fatura de {month ? monthLabel(month).toLowerCase() : '…'}
            </h2>
            <IconButton
              label="Próxima fatura"
              disabled={!detail}
              onClick={() => detail && setParams({ fatura: detail.nextMonth }, { replace: true })}
            >
              <ChevronRight className="size-5" />
            </IconButton>
          </div>

          {invoice.isPending && <Skeleton className="h-48" />}
          {invoice.isError && <ErrorState error={invoice.error} onRetry={() => invoice.refetch()} />}
          {detail && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4 rounded-cartao bg-section p-4">
                <div>
                  <p className="text-sm text-ink-2">Total da fatura</p>
                  <p className="text-3xl font-bold">
                    <Money value={detail.invoice.total} />
                  </p>
                  <p className="mt-1 text-sm text-ink-2">
                    Fecha em {shortDate(detail.invoice.closingDate)} · vence em {shortDate(detail.invoice.dueDate)}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <InvoiceBadge status={detail.invoice.status} />
                  {detail.invoice.status === 'PAGA' ? (
                    <>
                      <p className="text-right text-sm text-ink-2">
                        Paga em {shortDate(detail.invoice.paidDate!)}
                        {paidAccount && ` com ${paidAccount}`}
                      </p>
                      <Button
                        variant="tertiary"
                        size="compact"
                        icon={<Undo2 className="size-4" />}
                        loading={undo.isPending}
                        onClick={() => undo.mutate(undefined, { onSuccess: () => toast('Pagamento desfeito.') })}
                      >
                        Desfazer pagamento
                      </Button>
                    </>
                  ) : (
                    detail.invoice.total > 0 && <Button onClick={() => setPaying(true)}>Marcar fatura como paga</Button>
                  )}
                </div>
              </div>

              {detail.purchases.length === 0 ? (
                <p className="py-8 text-center text-ink-2">Nenhuma compra nesta fatura.</p>
              ) : (
                <ul className="mt-4 divide-y divide-line">
                  {detail.purchases.map((tx) => (
                    <li key={tx.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{tx.description}</p>
                        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                          {shortDate(tx.date)}
                          {tx.categoryId && <span>· {categories.data?.find((c) => c.id === tx.categoryId)?.name}</span>}
                          {tx.installmentPlanId && <Badge tone="brand">Parcelada</Badge>}
                          {tx.subscriptionId && <Badge tone="brand">Assinatura</Badge>}
                        </p>
                      </div>
                      <Money value={tx.amount} kind="DESPESA" className="font-semibold" />
                      {tx.subscriptionId ? (
                        <IconButton label={`Gerenciar assinatura ${tx.description}`} onClick={() => navigate('/assinaturas')}>
                          <Repeat className="size-5" />
                        </IconButton>
                      ) : tx.installmentPlanId ? (
                        <IconButton
                          label={`Ver parcelamento de ${tx.description}`}
                          onClick={() => navigate(`/parcelamentos?ver=${tx.installmentPlanId}`)}
                        >
                          <Layers className="size-5" />
                        </IconButton>
                      ) : (
                        <IconButton label={`Editar ${tx.description}`} onClick={() => openForm({ editing: tx })}>
                          <Pencil className="size-5" />
                        </IconButton>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Panel>
      </div>

      {editing && <CardForm card={card} onClose={() => setEditing(false)} />}
      {paying && detail && (
        <PayInvoiceDialog
          card={card}
          month={month}
          total={detail.invoice.total}
          dueDate={detail.invoice.dueDate}
          onClose={() => setPaying(false)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          danger
          title="Excluir cartão"
          confirmLabel="Excluir cartão"
          loading={remove.isPending}
          onClose={() => setDeleting(false)}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                toast('Cartão excluído.')
                navigate('/cartoes', { replace: true })
              },
            })
          }
        >
          Excluir <strong className="text-ink">{card.name}</strong>? Todas as compras, parcelamentos, assinaturas e
          faturas deste cartão também serão excluídos. Isso não pode ser desfeito.
        </ConfirmDialog>
      )}
    </div>
  )
}

/** Resumo das assinaturas ativas do cartão, com o total mensal. */
function CardSubscriptions({ cardId }: { cardId: string }) {
  const subscriptions = useSubscriptions()
  const active = (subscriptions.data ?? []).filter((s) => s.cardId === cardId && s.status === 'ATIVA')
  if (active.length === 0) return null
  const total = active.reduce((sum, s) => sum + s.amount, 0)
  return (
    <Link
      to="/assinaturas"
      className="flex items-center justify-between gap-3 rounded-cartao border border-line bg-surface px-4 py-3 hover:bg-hover"
    >
      <span className="flex min-w-0 items-center gap-2 text-sm">
        <Repeat className="size-4 shrink-0 text-ink-2" aria-hidden="true" />
        {active.length} {active.length === 1 ? 'assinatura ativa' : 'assinaturas ativas'}
      </span>
      <span className="shrink-0 text-sm whitespace-nowrap">
        <Money value={total} className="font-semibold" />
        <span className="text-ink-2">/mês</span>
      </span>
    </Link>
  )
}

function PayInvoiceDialog({
  card,
  month,
  total,
  dueDate,
  onClose,
}: {
  card: Card
  month: string
  total: number
  dueDate: string
  onClose: () => void
}) {
  const toast = useToast()
  const accounts = useAccounts()
  const active = (accounts.data ?? []).filter((a) => !a.archived)
  const [accountId, setAccountId] = useState(card.paymentAccountId ?? active[0]?.id ?? '')
  const [paidDate, setPaidDate] = useState(dueDate < today() ? dueDate : today())
  const [error, setError] = useState<string | null>(null)
  const mutation = useFinanceMutation((body: unknown) => api.post(`/api/cards/${card.id}/invoices/${month}/payment`, body))

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!accountId) {
      setError('Escolha a carteira.')
      return
    }
    mutation.mutate(
      { accountId, paidDate },
      {
        onSuccess: () => {
          toast('Fatura paga. O valor saiu da carteira escolhida.')
          onClose()
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.'),
      },
    )
  }

  return (
    <Modal
      open
      title="Pagar fatura"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-fatura" loading={mutation.isPending} loadingText="Salvando…">
            Confirmar pagamento
          </Button>
        </>
      }
    >
      <form id="form-fatura" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <p>
          Fatura de {monthLabel(month).toLowerCase()} do {card.name}:{' '}
          <Money value={total} className="font-semibold" />
        </p>
        {error && (
          <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <Field label="Pago com qual carteira">
          {(id) => (
            <Select id={id} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Escolha a carteira</option>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Data do pagamento">
          {(id) => <Input id={id} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  )
}

function CardForm({ card, onClose }: { card: Card | null; onClose: () => void }) {
  const toast = useToast()
  const accounts = useAccounts()
  const [name, setName] = useState(card?.name ?? '')
  const [limit, setLimit] = useState(moneyInput(card?.creditLimit))
  const [closingDay, setClosingDay] = useState(String(card?.closingDay ?? ''))
  const [dueDay, setDueDay] = useState(String(card?.dueDay ?? ''))
  const [paymentAccountId, setPaymentAccountId] = useState(card?.paymentAccountId ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const dirty = useDirty({ name, limit, closingDay, dueDay, paymentAccountId })
  const mutation = useFinanceMutation((body: unknown) =>
    card ? api.put(`/api/cards/${card.id}`, body) : api.post('/api/cards', body),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = parseMoneyInput(limit)
    const closing = Number(closingDay)
    const due = Number(dueDay)
    const next: Record<string, string> = {}
    if (!name.trim()) next.name = 'Informe o nome do cartão.'
    if (value === null || value < 0) next.creditLimit = 'Informe o limite.'
    if (!Number.isInteger(closing) || closing < 1 || closing > 31) next.closingDay = 'Use um dia de 1 a 31.'
    if (!Number.isInteger(due) || due < 1 || due > 31) next.dueDay = 'Use um dia de 1 a 31.'
    setErrors(next)
    if (Object.keys(next).length) return
    mutation.mutate(
      // O nome já é a instituição (Nubank, PicPay…); a instituição antiga, se houver, é mantida.
      { name: name.trim(), institution: card?.institution ?? null, creditLimit: value, closingDay: closing, dueDay: due, paymentAccountId: paymentAccountId || null },
      {
        onSuccess: () => {
          toast(card ? 'Cartão atualizado.' : 'Cartão cadastrado.')
          onClose()
        },
        onError: (e) => e instanceof ApiError && setErrors({ ...e.fields, form: e.message }),
      },
    )
  }

  return (
    <Modal
      open
      title={card ? 'Editar cartão' : 'Novo cartão'}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-cartao" loading={mutation.isPending} loadingText="Salvando…">
            Salvar
          </Button>
        </>
      }
    >
      <form id="form-cartao" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {errors.form && (
          <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
            {errors.form}
          </p>
        )}
        {!card && (
          <p className="rounded-botao bg-section px-4 py-3 text-sm text-ink-2">
            Cadastre aqui seus cartões de crédito para acompanhar o limite e saber quando a fatura fecha e vence. Cartão de
            débito é uma carteira: cadastre em Carteiras.
          </p>
        )}
        <Field label="Nome do cartão" error={errors.name} help="Use o nome do banco ou da instituição do cartão.">
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.name)}
              placeholder="Ex.: Nubank, PicPay, Banco do Brasil"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Limite total" error={errors.creditLimit}>
          {(id, d) => (
            <MoneyInput
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.creditLimit)}
              placeholder="0,00"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-5">
          <Field label="Dia do fechamento" error={errors.closingDay} help="Compras a partir desse dia vão para a fatura seguinte.">
            {(id, d) => (
              <Input
                id={id}
                inputMode="numeric"
                aria-describedby={d}
                aria-invalid={Boolean(errors.closingDay)}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
              />
            )}
          </Field>
          <Field label="Dia do vencimento" error={errors.dueDay}>
            {(id, d) => (
              <Input
                id={id}
                inputMode="numeric"
                aria-describedby={d}
                aria-invalid={Boolean(errors.dueDay)}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
              />
            )}
          </Field>
        </div>
        <Field label="Carteira que paga a fatura" optional help="Sugerida ao marcar a fatura como paga.">
          {(id, d) => (
            <Select id={id} aria-describedby={d} value={paymentAccountId} onChange={(e) => setPaymentAccountId(e.target.value)}>
              <option value="">Escolher na hora</option>
              {(accounts.data ?? [])
                .filter((a) => !a.archived)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </form>
    </Modal>
  )
}
