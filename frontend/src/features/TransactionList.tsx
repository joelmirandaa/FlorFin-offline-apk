import { Check, MoreVertical, Pencil, Repeat, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'

import { ConfirmDialog, Modal } from '../components/Modal'
import { StatusBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import { Alert, Button, Field, Input, Money, MoneyInput, Select, cx } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useBackHandler } from '../lib/back'
import { money, moneyInput, parseMoneyInput, shortDate, today, weekdayDate } from '../lib/format'
import { isDone, isPending } from '../lib/labels'
import { usePrefs } from '../lib/prefs'
import { useAccounts, useCards, useCategories, useFinanceMutation } from '../lib/queries'
import type { Transaction } from '../lib/types'
import { useTransactionForm } from './TransactionForm'

/** Lista de lançamentos agrupada por dia, com ações. */
export function TransactionList({ items, groupByDay = true }: { items: Transaction[]; groupByDay?: boolean }) {
  const [settling, setSettling] = useState<Transaction | null>(null)
  const [deleting, setDeleting] = useState<Transaction | null>(null)

  const groups = new Map<string, Transaction[]>()
  for (const tx of items) {
    const key = groupByDay ? tx.date : 'all'
    groups.set(key, [...(groups.get(key) ?? []), tx])
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        {[...groups.entries()].map(([day, list]) => (
          <section key={day} aria-label={groupByDay ? weekdayDate(day) : undefined}>
            {groupByDay && <h3 className="mb-2 text-sm font-semibold text-ink-2">{weekdayDate(day)}</h3>}
            <ul className="divide-y divide-line rounded-cartao border border-line bg-surface">
              {list.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} onSettle={setSettling} onDelete={setDeleting} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {settling && <SettleDialog tx={settling} onClose={() => setSettling(null)} />}
      {deleting && <DeleteDialog tx={deleting} onClose={() => setDeleting(null)} />}
    </>
  )
}

export function TransactionRow({
  tx,
  onSettle,
  onDelete,
  compact,
}: {
  tx: Transaction
  onSettle: (tx: Transaction) => void
  onDelete: (tx: Transaction) => void
  compact?: boolean
}) {
  const categories = useCategories()
  const accounts = useAccounts()
  const cards = useCards()
  const openForm = useTransactionForm()
  const navigate = useNavigate()
  const toast = useToast()
  const reopen = useFinanceMutation(() => api.post(`/api/transactions/${tx.id}/reopen`))

  const category = categories.data?.find((c) => c.id === tx.categoryId)?.name
  const accountName = accounts.data?.find((a) => a.id === tx.accountId)?.name
  const cardName = cards.data?.find((c) => c.id === tx.cardId)?.name
  const pending = isPending(tx)
  const done = isDone(tx)
  // Deixa claro de qual conta o dinheiro saiu (ou em qual entrou).
  const where = tx.cardId
    ? cardName
    : accountName && done
      ? `${tx.kind === 'RECEITA' ? 'Recebido em' : 'Pago com'} ${accountName}`
      : accountName

  return (
    <li className="flex min-w-0 items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{tx.description}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
          {compact && <span>{shortDate(tx.date)}</span>}
          {category && <span>{category}</span>}
          {where && <span>{category ? '· ' : ''}{where}</span>}
          <StatusBadge status={tx.status} />
        </p>
      </div>
      <Money value={tx.amount} kind={tx.kind} className="font-semibold" />
      {pending && (
        <span className="hidden sm:block">
          <Button variant="secondary" size="compact" icon={<Check className="size-4" />} onClick={() => onSettle(tx)}>
            {tx.kind === 'RECEITA' ? 'Recebi' : 'Paguei'}
          </Button>
        </span>
      )}
      <RowMenu
        items={[
          pending && {
            label: tx.kind === 'RECEITA' ? 'Marcar como recebida' : 'Marcar como paga',
            icon: <Check className="size-4" />,
            onClick: () => onSettle(tx),
            mobileOnly: true,
          },
          done && {
            label: tx.kind === 'RECEITA' ? 'Desfazer recebimento' : 'Desfazer pagamento',
            icon: <RotateCcw className="size-4" />,
            onClick: () =>
              reopen.mutate(undefined, {
                onSuccess: () => toast('Lançamento reaberto. O saldo da carteira foi ajustado.'),
                onError: (e) => toast(e.message, 'danger'),
              }),
          },
          // A cobrança da assinatura muda pela assinatura (reajuste, pausa, cancelamento).
          Boolean(tx.subscriptionId) && {
            label: 'Gerenciar assinatura',
            icon: <Repeat className="size-4" />,
            onClick: () => navigate('/assinaturas'),
          },
          !tx.subscriptionId && { label: 'Editar', icon: <Pencil className="size-4" />, onClick: () => openForm({ editing: tx }) },
          !tx.subscriptionId && {
            label: tx.installmentPlanId ? 'Excluir parcelamento' : 'Excluir',
            icon: <Trash2 className="size-4" />,
            onClick: () => onDelete(tx),
            danger: true,
          },
        ]}
      />
    </li>
  )
}

interface MenuItem {
  label: string
  icon: ReactNode
  onClick: () => void
  danger?: boolean
  mobileOnly?: boolean
}

const MENU_WIDTH = 224
const MENU_GAP = 4
const SCREEN_MARGIN = 8

/**
 * Menu de ações. Abre numa camada própria (portal, posição fixa), para nunca ser cortado pelo card
 * ou pela lista; abre para cima quando não há espaço embaixo.
 */
export function RowMenu({ items }: { items: (MenuItem | false | undefined | null)[] }) {
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const visible = items.filter(Boolean) as MenuItem[]
  // Voltar com o menu aberto fecha o menu.
  useBackHandler(open, () => setOpen(false))

  useLayoutEffect(() => {
    if (!open) {
      return
    }
    const place = () => {
      const button = buttonRef.current?.getBoundingClientRect()
      const menu = menuRef.current
      if (!button || !menu) {
        return
      }
      const height = menu.offsetHeight
      const width = Math.min(MENU_WIDTH, window.innerWidth - 2 * SCREEN_MARGIN)
      const below = window.innerHeight - button.bottom
      const top =
        below >= height + MENU_GAP + SCREEN_MARGIN || below >= button.top
          ? Math.min(button.bottom + MENU_GAP, window.innerHeight - height - SCREEN_MARGIN)
          : Math.max(button.top - height - MENU_GAP, SCREEN_MARGIN)
      const left = Math.min(
        Math.max(button.right - width, SCREEN_MARGIN),
        window.innerWidth - width - SCREEN_MARGIN,
      )
      setStyle({ position: 'fixed', top, left, width, maxHeight: window.innerHeight - 2 * SCREEN_MARGIN })
    }
    place()
    // Rolar a página ou mudar o tamanho da tela reposiciona o menu junto do botão; se o botão sair da
    // tela, o menu fecha em vez de ficar solto no lugar errado.
    const follow = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) {
        return
      }
      const button = buttonRef.current?.getBoundingClientRect()
      if (!button || button.bottom < 0 || button.top > window.innerHeight) {
        setOpen(false)
        return
      }
      place()
    }
    window.addEventListener('resize', follow)
    window.addEventListener('scroll', follow, true)
    return () => {
      window.removeEventListener('resize', follow)
      window.removeEventListener('scroll', follow, true)
    }
  }, [open])

  useEffect(() => {
    // Foco no primeiro item depois que o menu já está visível e posicionado (teclado e leitores de tela).
    if (open && style.visibility !== 'hidden') {
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
      ;[...items].find((item) => item.offsetParent !== null)?.focus({ preventScroll: true })
    }
  }, [open, style.visibility])

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Mais ações"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setStyle({ visibility: 'hidden', position: 'fixed', top: 0, left: 0 })
          setOpen((v) => !v)
        }}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-botao text-ink-2 hover:bg-hover"
      >
        <MoreVertical className="size-5" />
      </button>
      {open &&
        createPortal(
          <ul
            ref={menuRef}
            role="menu"
            style={style}
            className="z-50 overflow-y-auto rounded-botao border border-line bg-surface py-1 shadow-raised"
          >
            {visible.map((item) => (
              <li key={item.label} role="none" className={cx(item.mobileOnly && 'sm:hidden')}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    item.onClick()
                  }}
                  className={cx(
                    'flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-selected focus-visible:bg-selected',
                    item.danger && 'text-danger',
                  )}
                >
                  {item.icon}
                  {item.label}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  )
}

/**
 * Marcar como paga ou recebida: pergunta a conta, o valor efetivo e a data, e mostra como o saldo da
 * conta fica. A API local recusa uma segunda baixa, então o valor nunca sai duas vezes.
 */
export function SettleDialog({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const accounts = useAccounts()
  const toast = useToast()
  const { hideValues } = usePrefs()
  const activeAccounts = (accounts.data ?? []).filter((a) => !a.archived)
  const [chosenAccount, setAccountId] = useState(
    tx.accountId && activeAccounts.some((a) => a.id === tx.accountId) ? tx.accountId : '',
  )
  const accountId = chosenAccount || activeAccounts[0]?.id || ''
  const account = activeAccounts.find((a) => a.id === accountId)
  const [date, setDate] = useState(tx.date > today() ? today() : tx.date)
  const [amount, setAmount] = useState(moneyInput(tx.amount))
  const [error, setError] = useState<string | null>(null)
  const mutation = useFinanceMutation((body: unknown) => api.post(`/api/transactions/${tx.id}/settle`, body))
  const income = tx.kind === 'RECEITA'

  const value = parseMoneyInput(amount)
  // Antes da data do saldo informado, o valor já está dentro desse saldo e não muda nada.
  const beforeBalanceDate = account !== undefined && date < account.balanceDate
  const after =
    account && value !== null && !beforeBalanceDate ? account.balance + (income ? value : -value) : null

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!accountId) {
      setError('Escolha a carteira.')
      return
    }
    if (value === null || value <= 0) {
      setError('Informe um valor maior que zero.')
      return
    }
    if (!date) {
      setError('Informe a data.')
      return
    }
    mutation.mutate(
      { accountId, date, amount: value },
      {
        onSuccess: () => {
          toast(
            income
              ? `Recebimento confirmado. O saldo de ${account?.name ?? 'sua carteira'} foi atualizado.`
              : `Despesa paga com ${account?.name ?? 'sua carteira'}. O saldo foi atualizado.`,
          )
          onClose()
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.'),
      },
    )
  }

  return (
    <Modal
      open
      title={income ? 'Confirmar recebimento' : 'Marcar como paga'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="form-baixa"
            loading={mutation.isPending}
            loadingText="Salvando…"
            disabled={activeAccounts.length === 0}
          >
            Confirmar
          </Button>
        </>
      }
    >
      <form id="form-baixa" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div className="flex items-baseline justify-between gap-3 rounded-botao bg-section px-4 py-3">
          <p className="min-w-0 truncate font-medium">{tx.description}</p>
          <Money value={tx.amount} kind={tx.kind} className="font-semibold" />
        </div>
        {error && (
          <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        {activeAccounts.length === 0 ? (
          <p className="text-ink-2">Cadastre uma carteira em Carteiras para registrar onde o valor entrou ou saiu.</p>
        ) : (
          <>
            <Field
              label={income ? 'Em qual carteira o dinheiro entrou?' : 'De qual carteira o dinheiro saiu?'}
              help={
                after !== null && account ? (
                  <>
                    Saldo de {account.name}: <Money value={account.balance} /> →{' '}
                    <Money value={after} className="font-semibold text-ink" />
                  </>
                ) : undefined
              }
            >
              {(id, describedBy) => (
                <Select id={id} aria-describedby={describedBy} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {hideValues ? '' : ` (saldo ${money(a.balance)})`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid gap-5 md:grid-cols-2">
              <Field label={income ? 'Valor recebido' : 'Valor pago'} help="Pode ser diferente do previsto.">
                {(id, describedBy) => (
                  <MoneyInput
                    id={id}
                    aria-describedby={describedBy}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                )}
              </Field>
              <Field label={income ? 'Data do recebimento' : 'Data do pagamento'}>
                {(id) => <Input id={id} type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />}
              </Field>
            </div>
            {beforeBalanceDate && account && (
              <Alert tone="warning">
                Essa data é anterior ao saldo informado de {account.name} ({shortDate(account.balanceDate)}). O valor
                já está dentro desse saldo, então o saldo da carteira não muda.
              </Alert>
            )}
          </>
        )}
      </form>
    </Modal>
  )
}

/**
 * Confirmação de exclusão. Se o lançamento já foi pago ou recebido, avisa que o valor volta ao saldo
 * da conta (o saldo é recalculado a partir dos lançamentos, então não sobra nada para estornar à mão).
 * Parcelas são excluídas junto com o parcelamento, para manter as faturas corretas.
 */
export function DeleteDialog({
  tx,
  onClose,
  onDeleted,
}: {
  tx: Transaction
  onClose: () => void
  onDeleted?: () => void
}) {
  const toast = useToast()
  const accounts = useAccounts()
  const [scope, setScope] = useState<'ONE' | 'FOLLOWING'>('ONE')
  const installment = Boolean(tx.installmentPlanId)
  const mutation = useFinanceMutation(() =>
    installment
      ? api.delete(`/api/installments/${tx.installmentPlanId}`)
      : api.delete(`/api/transactions/${tx.id}?scope=${scope}`),
  )
  const accountName = accounts.data?.find((a) => a.id === tx.accountId)?.name ?? 'da carteira'

  return (
    <ConfirmDialog
      open
      danger
      title={installment ? 'Excluir parcelamento' : 'Excluir lançamento'}
      confirmLabel={installment ? 'Excluir parcelamento' : 'Excluir'}
      loading={mutation.isPending}
      onClose={onClose}
      onConfirm={() =>
        mutation.mutate(undefined, {
          onSuccess: () => {
            toast(isDone(tx) ? 'Lançamento excluído. O saldo da carteira foi ajustado.' : 'Lançamento excluído.')
            onClose()
            onDeleted?.()
          },
          onError: (e) => toast(e.message, 'danger'),
        })
      }
    >
      {installment ? (
        <p>
          <strong className="text-ink">{tx.description}</strong> é uma parcela. Para as faturas e o limite continuarem
          corretos, as parcelas são excluídas juntas. Excluir o parcelamento inteiro? Isso não pode ser desfeito.
        </p>
      ) : (
        <p>
          Excluir <strong className="text-ink">{tx.description}</strong>? Isso não pode ser desfeito.
        </p>
      )}
      {isDone(tx) && tx.accountId && (
        <p className="mt-3 rounded-botao bg-section px-4 py-3 text-sm">
          {tx.kind === 'RECEITA' ? 'Este valor já entrou' : 'Este valor já saiu'} de {accountName}. Ao excluir,{' '}
          <Money value={tx.amount} className="font-semibold text-ink" />{' '}
          {tx.kind === 'RECEITA' ? 'sai do saldo dessa carteira.' : 'volta para o saldo dessa carteira.'}
        </p>
      )}
      {tx.seriesId && !installment && (
        <fieldset className="mt-4 flex flex-col gap-2 text-ink">
          <legend className="mb-1 text-sm font-medium">Este lançamento se repete. Excluir:</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              name="escopo-exclusao"
              className="size-5 accent-[var(--c-brand)]"
              checked={scope === 'ONE'}
              onChange={() => setScope('ONE')}
            />
            Só este
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              name="escopo-exclusao"
              className="size-5 accent-[var(--c-brand)]"
              checked={scope === 'FOLLOWING'}
              onChange={() => setScope('FOLLOWING')}
            />
            Este e os próximos ainda pendentes
          </label>
          {scope === 'FOLLOWING' && (
            <p className="text-sm text-ink-2">Os próximos que já foram pagos ou recebidos continuam no histórico.</p>
          )}
        </fieldset>
      )}
    </ConfirmDialog>
  )
}
