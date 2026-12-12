import { Pause, Pencil, Play, Plus, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ConfirmDialog } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Badge, Button, EmptyState, ErrorState, Money, PageHeader, Skeleton, Tabs } from '../components/ui'
import { SubscriptionForm } from '../features/SubscriptionForm'
import { api } from '../lib/api'
import { shortDate } from '../lib/format'
import { useCards, useFinanceMutation, useSubscriptions } from '../lib/queries'
import type { Subscription, SubscriptionStatus } from '../lib/types'

const EMPTY: Record<SubscriptionStatus, { title: string; description: string }> = {
  ATIVA: {
    title: 'Nenhuma assinatura ativa',
    description: 'Cadastre Netflix, plano de celular e outros serviços cobrados no cartão todo mês.',
  },
  PAUSADA: { title: 'Nenhuma assinatura pausada', description: 'Assinaturas pausadas não entram nas faturas até serem retomadas.' },
  CANCELADA: { title: 'Nenhuma assinatura cancelada', description: 'Ao cancelar, a assinatura para de entrar nas faturas seguintes.' },
}

export default function SubscriptionsPage() {
  const subscriptions = useSubscriptions()
  const cards = useCards()
  const [tab, setTab] = useState<SubscriptionStatus>('ATIVA')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Subscription | null>(null)
  const [canceling, setCanceling] = useState<Subscription | null>(null)

  const all = subscriptions.data ?? []
  const active = all.filter((s) => s.status === 'ATIVA')
  const monthly = active.reduce((sum, s) => sum + s.amount, 0)
  const list = all.filter((s) => s.status === tab)
  const hasCards = (cards.data ?? []).some((c) => !c.archived)

  const newButton = (
    <Button icon={<Plus className="size-5" />} onClick={() => setFormOpen(true)} disabled={cards.isSuccess && !hasCards}>
      Nova assinatura
    </Button>
  )

  return (
    <div>
      <PageHeader
        title="Assinaturas"
        description={
          active.length > 0 ? (
            <>
              Você gasta <Money value={monthly} className="font-semibold text-ink" /> por mês com {active.length}{' '}
              {active.length === 1 ? 'assinatura ativa' : 'assinaturas ativas'}.
            </>
          ) : (
            'Serviços cobrados no cartão todo mês, como streaming e plano de celular.'
          )
        }
        actions={newButton}
      />
      {cards.isSuccess && !hasCards && (
        <p className="mb-4 rounded-botao bg-section px-4 py-3 text-sm text-ink-2">
          As assinaturas são cobradas no cartão de crédito.{' '}
          <Link to="/cartoes" className="font-semibold text-accent hover:underline">
            Cadastre um cartão
          </Link>{' '}
          primeiro.
        </p>
      )}
      <Tabs
        label="Situação"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'ATIVA', label: `Ativas${active.length ? ` (${active.length})` : ''}` },
          { value: 'PAUSADA', label: 'Pausadas' },
          { value: 'CANCELADA', label: 'Canceladas' },
        ]}
      />
      <div className="mt-6">
        {subscriptions.isPending && <Skeleton className="h-40 rounded-cartao" />}
        {subscriptions.isError && <ErrorState error={subscriptions.error} onRetry={() => subscriptions.refetch()} />}
        {subscriptions.isSuccess && list.length === 0 && (
          <EmptyState title={EMPTY[tab].title} description={EMPTY[tab].description} action={tab === 'ATIVA' && hasCards && newButton} />
        )}
        {list.length > 0 && (
          <ul className="divide-y divide-line rounded-cartao border border-line bg-surface">
            {list.map((subscription) => (
              <SubscriptionRow
                key={subscription.id}
                subscription={subscription}
                onEdit={() => setEditing(subscription)}
                onCancel={() => setCanceling(subscription)}
              />
            ))}
          </ul>
        )}
        {tab === 'ATIVA' && active.length > 0 && (
          <p className="mt-3 flex justify-between px-1 text-sm text-ink-2">
            <span>Total mensal</span>
            <Money value={monthly} className="font-semibold text-ink" />
          </p>
        )}
      </div>
      {formOpen && <SubscriptionForm onClose={() => setFormOpen(false)} />}
      {editing && <SubscriptionForm subscription={editing} onClose={() => setEditing(null)} />}
      {canceling && <CancelDialog subscription={canceling} onClose={() => setCanceling(null)} />}
    </div>
  )
}

function SubscriptionRow({
  subscription,
  onEdit,
  onCancel,
}: {
  subscription: Subscription
  onEdit: () => void
  onCancel: () => void
}) {
  const toast = useToast()
  const pause = useFinanceMutation(() => api.post(`/api/subscriptions/${subscription.id}/pause`))
  const resume = useFinanceMutation(() => api.post(`/api/subscriptions/${subscription.id}/resume`))
  const canceled = subscription.status === 'CANCELADA'

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{subscription.name}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
          <span>
            {subscription.cardName ?? 'Cartão'} · todo dia {subscription.billingDay}
          </span>
          {subscription.nextChargeDate && <span>· próxima em {shortDate(subscription.nextChargeDate)}</span>}
          {subscription.status === 'PAUSADA' && <Badge tone="warning">Pausada</Badge>}
          {canceled && subscription.canceledAt && (
            <Badge tone="neutral">Cancelada em {shortDate(subscription.canceledAt)}</Badge>
          )}
        </p>
      </div>
      <p className="text-right">
        <Money value={subscription.amount} className="font-semibold" />
        <span className="block text-xs text-ink-2">por mês</span>
      </p>
      {!canceled && (
        <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
          <Button variant="tertiary" size="compact" icon={<Pencil className="size-4" />} onClick={onEdit}>
            Editar
          </Button>
          {subscription.status === 'ATIVA' ? (
            <Button
              variant="tertiary"
              size="compact"
              icon={<Pause className="size-4" />}
              loading={pause.isPending}
              onClick={() =>
                pause.mutate(undefined, {
                  onSuccess: () => toast('Assinatura pausada. Ela não entra nas próximas faturas até você retomar.'),
                  onError: (e) => toast(e.message, 'danger'),
                })
              }
            >
              Pausar
            </Button>
          ) : (
            <Button
              variant="tertiary"
              size="compact"
              icon={<Play className="size-4" />}
              loading={resume.isPending}
              onClick={() =>
                resume.mutate(undefined, {
                  onSuccess: () => toast('Assinatura retomada. A cobrança volta a entrar na fatura.'),
                  onError: (e) => toast(e.message, 'danger'),
                })
              }
            >
              Retomar
            </Button>
          )}
          <Button variant="tertiary" size="compact" className="!text-danger" icon={<XCircle className="size-4" />} onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      )}
    </li>
  )
}

function CancelDialog({ subscription, onClose }: { subscription: Subscription; onClose: () => void }) {
  const toast = useToast()
  const mutation = useFinanceMutation(() => api.post(`/api/subscriptions/${subscription.id}/cancel`))
  return (
    <ConfirmDialog
      open
      danger
      title="Cancelar assinatura"
      confirmLabel="Cancelar assinatura"
      loading={mutation.isPending}
      onClose={onClose}
      onConfirm={() =>
        mutation.mutate(undefined, {
          onSuccess: () => {
            toast('Assinatura cancelada. Ela não entra mais nas faturas.')
            onClose()
          },
          onError: (e) => toast(e.message, 'danger'),
        })
      }
    >
      Cancelar <strong className="text-ink">{subscription.name}</strong>? Ela para de entrar nas faturas seguintes. As
      cobranças que já aconteceram continuam nas faturas delas. Não é possível retomar uma assinatura cancelada.
    </ConfirmDialog>
  )
}
