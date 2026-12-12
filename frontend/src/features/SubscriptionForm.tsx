import { useState, type FormEvent } from 'react'

import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Button, Field, Input, MoneyInput, Select } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useDirty } from '../lib/back'
import { addMonths, currentMonth, moneyInput, parseMoneyInput, shortDate, today } from '../lib/format'
import { useCards, useCategories, useFinanceMutation } from '../lib/queries'
import type { Subscription } from '../lib/types'

export interface SubscriptionFormInitial {
  cardId?: string
  name?: string
  amount?: number
  categoryId?: string
}

/** Data da cobrança no mês 'YYYY-MM' (dia 31 em fevereiro vira o último dia). */
function billingDate(month: string, day: number): string {
  const [year, m] = month.split('-').map(Number)
  const last = new Date(year, m, 0).getDate()
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** Primeira cobrança de uma assinatura nova: neste mês se o dia ainda não passou, senão no mês que vem. */
function firstCharge(day: number): string {
  const thisMonth = billingDate(currentMonth(), day)
  return thisMonth >= today() ? thisMonth : billingDate(addMonths(currentMonth(), 1), day)
}

/**
 * Cadastro e edição (reajuste) de assinatura no cartão. A assinatura lança sozinha uma compra por mês na fatura;
 * só a cobrança do mês ocupa o limite.
 */
export function SubscriptionForm({
  onClose,
  subscription,
  initial = {},
}: {
  onClose: () => void
  subscription?: Subscription
  initial?: SubscriptionFormInitial
}) {
  const toast = useToast()
  const cards = useCards()
  const categories = useCategories()
  const expenseCategories = (categories.data ?? []).filter((c) => c.kind === 'DESPESA')
  const defaultCategory = expenseCategories.find((c) => c.name === 'Assinaturas')?.id ?? ''
  const [name, setName] = useState(subscription?.name ?? initial.name ?? '')
  const [amount, setAmount] = useState(moneyInput(subscription?.amount ?? initial.amount))
  const [day, setDay] = useState(String(subscription?.billingDay ?? ''))
  const [cardId, setCardId] = useState(subscription?.cardId ?? initial.cardId ?? '')
  // Sem escolha, sugere a categoria "Assinaturas" (vazio = "Sem categoria" escolhido de propósito).
  const [categoryId, setCategoryId] = useState<string | null>(subscription ? (subscription.categoryId ?? '') : (initial.categoryId ?? null))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mutation = useFinanceMutation((body: unknown) =>
    subscription ? api.put(`/api/subscriptions/${subscription.id}`, body) : api.post('/api/subscriptions', body),
  )

  const selectedCategory = categoryId ?? defaultCategory
  const dirty = useDirty({ name, amount, day, cardId, categoryId })
  const dayValue = Number(day)
  const validDay = day !== '' && Number.isInteger(dayValue) && dayValue >= 1 && dayValue <= 31
  const activeCards = (cards.data ?? []).filter((c) => !c.archived || c.id === cardId)
  const lockedCard = Boolean(subscription || initial.cardId)

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = parseMoneyInput(amount)
    const next: Record<string, string> = {}
    if (!name.trim()) next.name = 'Informe o nome da assinatura.'
    if (value === null || value <= 0) next.amount = 'Informe o valor mensal.'
    if (!validDay) next.billingDay = 'Use um dia de 1 a 31.'
    if (!cardId) next.cardId = 'Escolha o cartão.'
    setErrors(next)
    if (Object.keys(next).length) return
    mutation.mutate(
      { cardId, name: name.trim(), amount: value, billingDay: dayValue, categoryId: selectedCategory || null },
      {
        onSuccess: () => {
          toast(
            subscription
              ? 'Assinatura atualizada. O novo valor vale a partir da próxima cobrança.'
              : 'Assinatura salva. Ela entra sozinha na fatura todo mês.',
          )
          onClose()
        },
        onError: (e) => e instanceof ApiError && setErrors({ ...e.fields, form: e.message }),
      },
    )
  }

  return (
    <Modal
      open
      title={subscription ? 'Editar assinatura' : 'Nova assinatura'}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-assinatura" loading={mutation.isPending} loadingText="Salvando…">
            Salvar
          </Button>
        </>
      }
    >
      <form id="form-assinatura" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {errors.form && (
          <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
            {errors.form}
          </p>
        )}
        <Field label="Nome" error={errors.name}>
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.name)}
              placeholder="Ex.: Netflix, plano de celular"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-5">
          <Field
            label="Valor mensal"
            error={errors.amount}
            help={subscription ? 'Reajuste: vale da próxima cobrança em diante.' : undefined}
          >
            {(id, d) => (
              <MoneyInput
                id={id}
                aria-describedby={d}
                aria-invalid={Boolean(errors.amount)}
                placeholder="0,00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onBlur={() => {
                  const parsed = parseMoneyInput(amount)
                  if (parsed !== null) setAmount(moneyInput(parsed))
                }}
              />
            )}
          </Field>
          <Field label="Dia da cobrança" error={errors.billingDay}>
            {(id, d) => (
              <Input
                id={id}
                inputMode="numeric"
                aria-describedby={d}
                aria-invalid={Boolean(errors.billingDay)}
                placeholder="Ex.: 15"
                value={day}
                onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
              />
            )}
          </Field>
        </div>
        <Field label="Cartão" error={errors.cardId}>
          {(id, d) => (
            <Select
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.cardId)}
              value={cardId}
              disabled={lockedCard}
              onChange={(e) => setCardId(e.target.value)}
            >
              <option value="">Escolha o cartão</option>
              {activeCards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Categoria" optional>
          {(id) => (
            <Select id={id} value={selectedCategory} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Sem categoria</option>
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <p className="rounded-botao bg-section px-4 py-3 text-sm text-ink-2">
          {!subscription && validDay && <>A primeira cobrança entra em {shortDate(firstCharge(dayValue))}. </>}
          Todo mês a cobrança entra sozinha na fatura. Só o valor do mês ocupa o limite do cartão: os meses seguintes não
          ficam reservados.
        </p>
      </form>
    </Modal>
  )
}
