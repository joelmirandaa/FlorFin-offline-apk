import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { ConfirmDialog, Modal } from '../components/Modal'
import { StatusBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import { Button, EmptyState, ErrorState, Money, PageHeader, Skeleton, Tabs } from '../components/ui'
import { InstallmentForm } from '../features/InstallmentForm'
import { api } from '../lib/api'
import { longDate, money, shortDate } from '../lib/format'
import { paymentMethodLabel } from '../lib/labels'
import { useAccounts, useCards, useFinanceMutation, useInstallment, useInstallments } from '../lib/queries'
import type { Installment } from '../lib/types'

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
  // ?ver=<id> abre o detalhe (ex.: vindo de uma parcela na fatura do cartão).
  const [params, setParams] = useSearchParams()
  const viewing = params.get('ver')
  const setViewing = (id: string | null) => setParams(id ? { ver: id } : {}, { replace: true })

  const list = (installments.data ?? []).filter((p) => (tab === 'ativos' ? !p.finished : p.finished))
  const remaining = (installments.data ?? [])
    .filter((p) => !p.finished && p.kind === 'DESPESA')
    .reduce((sum, p) => sum + p.remainingAmount, 0)

  /** "Cartão Nubank", "Carnê · Carteira Salário"… */
  function whereName(plan: Installment) {
    if (plan.cardId) {
      const card = cards.data?.find((c) => c.id === plan.cardId)?.name
      return card ? `Cartão ${card}` : 'Cartão de crédito'
    }
    const account = accounts.data?.find((a) => a.id === plan.accountId)?.name
    const method = plan.paymentMethod ? paymentMethodLabel[plan.paymentMethod] : null
    return [method, account].filter(Boolean).join(' · ') || null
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
                      <p className="text-sm text-ink-2">{whereName(plan) ?? 'Forma de pagamento não definida'}</p>
                    </div>
                    {plan.finished ? (
                      <Bloom />
                    ) : (
                      <Money value={plan.installmentAmount} className="font-semibold" />
                    )}
                  </div>
                  <div className="w-full">
                    <div className="mb-1.5 flex justify-between gap-3 text-sm">
                      <span className="font-semibold whitespace-nowrap numeros">
                        {plan.finished
                          ? `${plan.installments} de ${plan.installments} pagas`
                          : plan.currentNumber === 0
                            ? `Começa em ${shortDate(plan.firstDate)}`
                            : `Parcela ${plan.currentNumber} de ${plan.installments}`}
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
                      Faltam{' '}
                      <span className="font-semibold text-ink numeros">
                        {plan.remainingCount} {plan.remainingCount === 1 ? 'parcela' : 'parcelas'}
                      </span>{' '}
                      (<Money value={plan.remainingAmount} className="font-semibold text-ink" />)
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
              <div>
                <dt className="text-ink-2">Progresso</dt>
                <dd className="font-semibold numeros">
                  {detail.data.plan.finished
                    ? 'Todas pagas'
                    : detail.data.plan.currentNumber === 0
                      ? 'Ainda não começou'
                      : `Parcela ${detail.data.plan.currentNumber} de ${detail.data.plan.installments}`}
                </dd>
              </div>
              <div>
                <dt className="text-ink-2">Faltam</dt>
                <dd className="font-semibold numeros">
                  {detail.data.plan.remainingCount} {detail.data.plan.remainingCount === 1 ? 'parcela' : 'parcelas'} ·{' '}
                  {money(detail.data.plan.remainingAmount)}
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
