import { useState, type FormEvent } from 'react'

import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Button, Field, Input, Money, MoneyInput, Select, Tabs } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useDirty } from '../lib/back'
import { moneyInput, parseMoneyInput, today } from '../lib/format'
import { paymentMethodLabel } from '../lib/labels'
import { useAccounts, useCards, useCategories, useFinanceMutation } from '../lib/queries'
import type { Frequency, Kind, PaymentMethod } from '../lib/types'

/** Formas oferecidas fora do cartão, na ordem do seletor. */
const OTHER_METHODS: PaymentMethod[] = ['BOLETO', 'CARNE', 'DEBITO', 'OUTRO']

export interface InstallmentFormInitial {
  /** Compra parcelada no cartão: já vem com o cartão escolhido (ex.: "Nova compra" na tela do cartão). */
  cardId?: string
  description?: string
  categoryId?: string
  amount?: number
  date?: string
}

/**
 * Cadastro de parcelamento. É o mesmo cadastro da compra parcelada no cartão: um único registro, que aparece na tela
 * de parcelamentos e, quando é no cartão, nas faturas (uma parcela por mês).
 */
export function InstallmentForm({ onClose, initial = {} }: { onClose: () => void; initial?: InstallmentFormInitial }) {
  const toast = useToast()
  const categories = useCategories()
  const accounts = useAccounts()
  const cards = useCards()
  const fromCard = Boolean(initial.cardId)
  const [kind, setKind] = useState<Kind>('DESPESA')
  const [description, setDescription] = useState(initial.description ?? '')
  const [amount, setAmount] = useState(moneyInput(initial.amount))
  const [count, setCount] = useState('')
  const [firstDate, setFirstDate] = useState(initial.date ?? today())
  const [frequency, setFrequency] = useState<Frequency>('MENSAL')
  // "card:<id>" ou "method:<forma>"; na receita, não se usa.
  const [where, setWhere] = useState(initial.cardId ? `card:${initial.cardId}` : '')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState(initial.categoryId ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mutation = useFinanceMutation((body: unknown) => api.post('/api/installments', body))

  const dirty = useDirty({ kind, description, amount, count, firstDate, frequency, where, accountId, categoryId })
  const expense = kind === 'DESPESA'
  const isCard = expense && where.startsWith('card:')
  const amountValue = parseMoneyInput(amount)
  const countValue = Number(count)
  const validCount = count !== '' && Number.isInteger(countValue) && countValue >= 2 && countValue <= 120
  // Em centavos, para o total não ganhar casas decimais estranhas (0,1 × 3).
  const total = amountValue && amountValue > 0 && validCount ? (Math.round(amountValue * 100) * countValue) / 100 : null
  const activeAccounts = (accounts.data ?? []).filter((a) => !a.archived)
  const activeCards = (cards.data ?? []).filter((c) => !c.archived || c.id === initial.cardId)

  function submit(event: FormEvent) {
    event.preventDefault()
    const next: Record<string, string> = {}
    if (!description.trim()) next.description = 'Informe a descrição.'
    if (!amountValue || amountValue <= 0) next.installmentAmount = 'Informe o valor da parcela.'
    if (!validCount) next.installments = 'Use de 2 a 120 parcelas.'
    if (expense && !where) next.where = 'Escolha onde a compra foi feita.'
    setErrors(next)
    if (Object.keys(next).length) return
    const [type, value] = where.split(':')
    mutation.mutate(
      {
        kind,
        description,
        installmentAmount: amountValue,
        installments: countValue,
        firstDate,
        frequency: isCard ? 'MENSAL' : frequency,
        cardId: isCard ? value : null,
        paymentMethod: !expense ? null : isCard ? 'CARTAO' : type === 'method' ? value : null,
        accountId: isCard ? null : accountId || null,
        categoryId: categoryId || null,
      },
      {
        onSuccess: () => {
          toast(
            isCard
              ? 'Compra parcelada salva. Cada parcela já está na fatura do seu mês.'
              : 'Parcelamento cadastrado. As parcelas já aparecem nas projeções.',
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
      title={fromCard ? 'Compra parcelada' : 'Novo parcelamento'}
      onClose={onClose}
      dirty={dirty}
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
        {!fromCard && (
          <Tabs
            label="Tipo"
            value={kind}
            onChange={(value) => {
              setKind(value)
              setCategoryId('')
            }}
            options={[
              { value: 'DESPESA', label: 'Despesa' },
              { value: 'RECEITA', label: 'Receita' },
            ]}
          />
        )}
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
          <Field label="Valor da parcela" error={errors.installmentAmount}>
            {(id, d) => (
              <MoneyInput
                id={id}
                aria-describedby={d}
                aria-invalid={Boolean(errors.installmentAmount)}
                placeholder="0,00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onBlur={() => amountValue !== null && setAmount(moneyInput(amountValue))}
              />
            )}
          </Field>
          <Field label="Quantidade de parcelas" error={errors.installments}>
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
        <div className="flex items-center justify-between gap-3 rounded-botao bg-section px-4 py-3" aria-live="polite">
          <span className="text-sm text-ink-2">Total da compra</span>
          {total !== null ? (
            <span className="text-right">
              <Money value={total} className="text-lg font-bold" />
              <span className="block text-xs text-ink-2 numeros">
                {countValue}x de <Money value={amountValue as number} />
              </span>
            </span>
          ) : (
            <span className="text-sm text-ink-2">Informe a parcela e a quantidade</span>
          )}
        </div>
        {expense ? (
          <Field
            label="Onde foi feita a compra"
            error={errors.where ?? errors.cardId ?? errors.paymentMethod}
            help={
              isCard
                ? 'O total ocupa o limite do cartão. Cada parcela entra na fatura do seu mês e volta para o limite quando a fatura é paga.'
                : undefined
            }
          >
            {(id, d) => (
              <Select
                id={id}
                aria-describedby={d}
                aria-invalid={Boolean(errors.where)}
                value={where}
                disabled={fromCard}
                onChange={(e) => setWhere(e.target.value)}
              >
                <option value="">Escolha</option>
                {activeCards.length > 0 && (
                  <optgroup label="Cartões de crédito">
                    {activeCards.map((c) => (
                      <option key={c.id} value={`card:${c.id}`}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Outras formas">
                  {OTHER_METHODS.map((method) => (
                    <option key={method} value={`method:${method}`}>
                      {paymentMethodLabel[method]}
                    </option>
                  ))}
                </optgroup>
              </Select>
            )}
          </Field>
        ) : null}
        {!isCard && (
          <Field label={expense ? 'Pago com qual carteira' : 'Recebido em'} optional>
            {(id) => (
              <Select id={id} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Definir depois</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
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
      </form>
    </Modal>
  )
}
