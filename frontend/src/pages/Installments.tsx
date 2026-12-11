import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { ConfirmDialog, Modal } from '../components/Modal'
import { StatusBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Money,
  MoneyInput,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
} from '../components/ui'
import { api, ApiError } from '../lib/api'
import { longDate, money, parseMoneyInput, shortDate, today } from '../lib/format'
import { useAccounts, useCards, useCategories, useFinanceMutation, useInstallment, useInstallments } from '../lib/queries'
import type { Frequency, Installment, Kind } from '../lib/types'

function Bloom() {
  return (
    <img src="/brand/a-symbol.svg" alt="" className="desabrochar size-8" />
  )
}

export default function InstallmentsPage() {
  const installments = useInstallments()
  const cards = useCards()
  const accounts = useAccounts()
  const [tab, setTab] = useState<'ativos' | 'finalizados'>('ativos')
  const [formOpen, setFormOpen] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)

  const list = (installments.data ?? []).filter((p) => (tab === 'ativos' ? !p.finished : p.finished))
  const remaining = (installments.data ?? [])
    .filter((p) => !p.finished && p.kind === 'DESPESA')
    .reduce((sum, p) => sum + p.remainingAmount, 0)

  function whereName(plan: Installment) {
    return plan.cardId
      ? cards.data?.find((c) => c.id === plan.cardId)?.name
      : accounts.data?.find((a) => a.id === plan.accountId)?.name
  }

  return (
    <div>
      <PageHeader
        title="Parcelamentos"
        description={
          remaining > 0 ? (
            <>
              Ainda faltam <Money value={remaining} className="font-semibold text-ink" /> em parcelas.
            </>
          ) : (
            'Compras e compromissos parcelados, do início ao fim.'
          )
        }
        actions={
          <Button icon={<Plus className="size-5" />} onClick={() => setFormOpen(true)}>
            Novo parcelamento
          </Button>
        }
      />
      <Tabs
        label="Situação"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'ativos', label: 'Ativos' },
          { value: 'finalizados', label: 'Finalizados' },
        ]}
      />
      <div className="mt-6">
        {installments.isPending && (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Skeleton key={i} className="h-40 rounded-cartao" />
            ))}
          </div>
        )}
        {installments.isError && <ErrorState error={installments.error} onRetry={() => installments.refetch()} />}
        {installments.isSuccess && list.length === 0 && (
          <EmptyState
            title={tab === 'ativos' ? 'Nenhum parcelamento ativo' : 'Nenhum parcelamento finalizado ainda'}
            description={
              tab === 'ativos'
                ? 'Cadastre compras parceladas para ver quanto falta e quando cada uma termina.'
                : 'Quando a última parcela for paga, o parcelamento aparece aqui.'
            }
            action={
              tab === 'ativos' && (
                <Button icon={<Plus className="size-5" />} onClick={() => setFormOpen(true)}>
                  Novo parcelamento
                </Button>
              )
            }
          />
        )}
        <ul className="grid gap-4 md:grid-cols-2">
          {list.map((plan) => {
            const percent = (plan.paidCount / plan.installments) * 100
            return (
              <li key={plan.id}>
                <button
                  type="button"
                  onClick={() => setViewing(plan.id)}
                  className="flex w-full flex-col gap-4 rounded-cartao border border-line bg-surface p-5 text-left shadow-card transition hover:-translate-y-0.5"
                >
                  <div className="flex w-full items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-semibold">{plan.description}</p>
                      <p className="text-sm text-ink-2">{whereName(plan) ?? 'Sem carteira definida'}</p>
                    </div>
                    {plan.finished ? (
                      <Bloom />
                    ) : (
                      <Money value={plan.installmentAmount} className="font-semibold" />
                    )}
                  </div>
                  <div className="w-full">
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span className="font-semibold numeros">
                        {plan.paidCount} de {plan.installments}
                      </span>
                      <span className="text-ink-2">
                        {plan.finished ? 'Terminou em ' + longDate(plan.lastDate) : 'Termina em ' + longDate(plan.lastDate)}
                      </span>
                    </div>
                    <div
                      className="h-2 rounded-full bg-section"
                      role="progressbar"
                      aria-label={`${plan.paidCount} de ${plan.installments} parcelas pagas`}
                      aria-valuemin={0}
                      aria-valuemax={plan.installments}
                      aria-valuenow={plan.paidCount}
                    >
                      <div className="gradiente-marca h-2 rounded-full" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                  {!plan.finished && (
                    <p className="text-sm text-ink-2">
                      Faltam <Money value={plan.remainingAmount} className="font-semibold text-ink" />
                      {plan.nextDate && ` · próxima em ${shortDate(plan.nextDate)}`}
                    </p>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      {formOpen && <InstallmentForm onClose={() => setFormOpen(false)} />}
      {viewing && <InstallmentDetail id={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

function InstallmentDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useInstallment(id)
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const remove = useFinanceMutation(() => api.delete(`/api/installments/${id}`))

  return (
    <>
      <Modal
        open={!confirming}
        title={detail.data?.plan.description ?? 'Parcelamento'}
        onClose={onClose}
        footer={
          <Button variant="secondary" icon={<Trash2 className="size-4" />} onClick={() => setConfirming(true)}>
            Excluir parcelamento
          </Button>
        }
      >
        {detail.isPending && <Skeleton className="h-64" />}
        {detail.data && (
          <>
            <dl className="mb-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-ink-2">Valor total</dt>
                <dd className="font-semibold">
                  <Money value={detail.data.plan.totalAmount} />
                </dd>
              </div>
              <div>
                <dt className="text-ink-2">Parcelas</dt>
                <dd className="font-semibold numeros">
                  {detail.data.plan.installments}x de {money(detail.data.plan.installmentAmount)}
                </dd>
              </div>
            </dl>
            <h3 className="mb-2 text-sm font-semibold text-ink-2">Cronograma</h3>
            <ul className="divide-y divide-line rounded-cartao border border-line">
              {detail.data.schedule.map((tx) => (
                <li key={tx.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="w-12 font-semibold numeros text-ink-2">{tx.installmentNumber}ª</span>
                  <span className="flex-1 text-sm">
                    {tx.invoiceMonth ? `Fatura ${tx.invoiceMonth.split('-').reverse().join('/')}` : shortDate(tx.date)}
                  </span>
                  <StatusBadge status={tx.status} />
                  <Money value={tx.amount} className="text-sm font-semibold" />
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-ink-2">
              Para marcar uma parcela como paga, use Lançamentos ou, no cartão, pague a fatura.
            </p>
          </>
        )}
      </Modal>
      <ConfirmDialog
        open={confirming}
        danger
        title="Excluir parcelamento"
        confirmLabel="Excluir"
        loading={remove.isPending}
        onClose={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast('Parcelamento excluído.')
              onClose()
            },
          })
        }
      >
        Todas as parcelas, inclusive as já pagas, serão excluídas. Isso não pode ser desfeito.
      </ConfirmDialog>
    </>
  )
}

function InstallmentForm({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const categories = useCategories()
  const accounts = useAccounts()
  const cards = useCards()
  const [kind, setKind] = useState<Kind>('DESPESA')
  const [description, setDescription] = useState('')
  const [total, setTotal] = useState('')
  const [count, setCount] = useState('')
  const [firstDate, setFirstDate] = useState(today())
  const [frequency, setFrequency] = useState<Frequency>('MENSAL')
  const [where, setWhere] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mutation = useFinanceMutation((body: unknown) => api.post('/api/installments', body))

  const totalValue = parseMoneyInput(total)
  const countValue = Number(count)
  const preview =
    totalValue && Number.isInteger(countValue) && countValue >= 2
      ? `${countValue}x de ${money(Math.floor((totalValue / countValue) * 100) / 100)}`
      : null
  const isCard = where.startsWith('card:')

  function submit(event: FormEvent) {
    event.preventDefault()
    const next: Record<string, string> = {}
    if (!description.trim()) next.description = 'Informe a descrição.'
    if (!totalValue || totalValue <= 0) next.totalAmount = 'Informe o valor total.'
    if (!Number.isInteger(countValue) || countValue < 2 || countValue > 120) next.installments = 'Use de 2 a 120 parcelas.'
    setErrors(next)
    if (Object.keys(next).length) return
    const [type, id] = where.split(':')
    mutation.mutate(
      {
        kind,
        description,
        totalAmount: totalValue,
        installments: countValue,
        firstDate,
        frequency: isCard ? 'MENSAL' : frequency,
        accountId: type === 'account' ? id : null,
        cardId: type === 'card' ? id : null,
        categoryId: categoryId || null,
      },
      {
        onSuccess: () => {
          toast('Parcelamento cadastrado. As parcelas já aparecem nas projeções.')
          onClose()
        },
        onError: (e) => e instanceof ApiError && setErrors({ ...e.fields, form: e.message }),
      },
    )
  }

  return (
    <Modal
      open
      title="Novo parcelamento"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-parcelamento" loading={mutation.isPending} loadingText="Salvando…">
            Salvar
          </Button>
        </>
      }
    >
      <form id="form-parcelamento" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <Tabs
          label="Tipo"
          value={kind}
          onChange={(value) => {
            setKind(value)
            setCategoryId('')
            if (value === 'RECEITA' && isCard) setWhere('')
          }}
          options={[
            { value: 'DESPESA', label: 'Despesa' },
            { value: 'RECEITA', label: 'Receita' },
          ]}
        />
        {errors.form && (
          <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
            {errors.form}
          </p>
        )}
        <Field label="Descrição" error={errors.description}>
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.description)}
              placeholder="Ex.: Geladeira"
              value={description}
              maxLength={100}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-5">
          <Field label="Valor total" error={errors.totalAmount}>
            {(id, d) => (
              <MoneyInput
                id={id}
                aria-describedby={d}
                aria-invalid={Boolean(errors.totalAmount)}
                placeholder="0,00"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
              />
            )}
          </Field>
          <Field label="Parcelas" error={errors.installments} help={preview ?? undefined}>
            {(id, d) => (
              <Input
                id={id}
                inputMode="numeric"
                aria-describedby={d}
                aria-invalid={Boolean(errors.installments)}
                placeholder="Ex.: 10"
                value={count}
                onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))}
              />
            )}
          </Field>
        </div>
        <Field label={kind === 'DESPESA' ? 'Pago com' : 'Recebido em'} optional>
          {(id) => (
            <Select id={id} value={where} onChange={(e) => setWhere(e.target.value)}>
              <option value="">Definir depois</option>
              <optgroup label="Carteiras">
                {(accounts.data ?? []).filter((a) => !a.archived).map((a) => (
                  <option key={a.id} value={`account:${a.id}`}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
              {kind === 'DESPESA' && (
                <optgroup label="Cartões de crédito">
                  {(cards.data ?? []).filter((c) => !c.archived).map((c) => (
                    <option key={c.id} value={`card:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-5">
          <Field label={isCard ? 'Data da compra' : 'Primeira parcela'}>
            {(id) => <Input id={id} type="date" value={firstDate} onChange={(e) => setFirstDate(e.target.value)} />}
          </Field>
          <Field label="Frequência">
            {(id) => (
              <Select
                id={id}
                value={isCard ? 'MENSAL' : frequency}
                disabled={isCard}
                onChange={(e) => setFrequency(e.target.value as Frequency)}
              >
                <option value="MENSAL">Mensal</option>
                <option value="SEMANAL">Semanal</option>
                <option value="ANUAL">Anual</option>
              </Select>
            )}
          </Field>
        </div>
        <Field label="Categoria" optional>
          {(id) => (
            <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Sem categoria</option>
              {(categories.data ?? []).filter((c) => c.kind === kind).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {isCard && (
          <p className="text-sm text-ink-2">
            A primeira parcela entra na fatura da data da compra; cada parcela seguinte, na fatura do mês seguinte.
          </p>
        )}
      </form>
    </Modal>
  )
}
