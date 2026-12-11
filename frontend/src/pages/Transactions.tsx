import { Plus, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { MonthPicker } from '../components/MonthPicker'
import { Button, EmptyState, ErrorState, Input, Money, PageHeader, Select, Skeleton, Tabs } from '../components/ui'
import { useTransactionForm } from '../features/TransactionForm'
import { TransactionList } from '../features/TransactionList'
import { currentMonth, monthRange } from '../lib/format'
import { useAccounts, useTransactions } from '../lib/queries'
import type { DisplayStatus } from '../lib/types'

type KindTab = 'TODOS' | 'DESPESA'

/** Ordem das situações no filtro. Para ver só receitas, use "Previstas" ou "Recebidas". */
const STATUS_OPTIONS: DisplayStatus[] = ['PENDENTE', 'ATRASADA', 'PAGA', 'NO_CARTAO', 'PREVISTA', 'RECEBIDA']
const statusFilterLabel: Record<DisplayStatus, string> = {
  PENDENTE: 'Pendentes',
  ATRASADA: 'Atrasadas',
  PAGA: 'Pagas',
  NO_CARTAO: 'No cartão',
  PREVISTA: 'Receitas previstas',
  RECEBIDA: 'Receitas recebidas',
}

export default function TransactionsPage() {
  const [params, setParams] = useSearchParams()
  const openForm = useTransactionForm()
  const accounts = useAccounts()

  const month = params.get('mes') ?? currentMonth()
  const kind: KindTab = params.get('tipo') === 'DESPESA' ? 'DESPESA' : 'TODOS'
  const rawStatus = params.get('situacao') ?? ''
  // Receitas e despesas não combinam: na aba Despesas, uma situação de receita é ignorada.
  const status =
    kind === 'DESPESA' && (rawStatus === 'PREVISTA' || rawStatus === 'RECEBIDA') ? '' : rawStatus
  const where = params.get('onde') ?? ''
  const [search, setSearch] = useState(params.get('busca') ?? '')
  const [debounced, setDebounced] = useState(search)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  function update(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) {
      next.set(key, value)
    } else {
      next.delete(key)
    }
    setParams(next, { replace: true })
  }

  const query = useMemo(() => {
    const range = monthRange(month)
    const q = new URLSearchParams({ from: range.from, to: range.to })
    if (kind !== 'TODOS') q.set('kind', kind)
    if (status) q.set('status', status)
    if (where.startsWith('account:')) q.set('accountId', where.slice(8))
    if (debounced.trim()) q.set('q', debounced.trim())
    return q
  }, [month, kind, status, where, debounced])

  const transactions = useTransactions(query)
  const items = transactions.data ?? []
  const income = items.filter((t) => t.kind === 'RECEITA').reduce((sum, t) => sum + t.amount, 0)
  const expenses = items.filter((t) => t.kind === 'DESPESA').reduce((sum, t) => sum + t.amount, 0)
  const hasFilters = Boolean(status || where || debounced)

  return (
    <div>
      <PageHeader
        title="Lançamentos"
        description="Despesas e receitas do mês. Marque o que foi pago para manter os saldos em dia."
        actions={
          <>
            <Button variant="secondary" icon={<Plus className="size-5" />} onClick={() => openForm({ kind: 'RECEITA' })}>
              Nova receita
            </Button>
            <Button icon={<Plus className="size-5" />} onClick={() => openForm({ kind: 'DESPESA' })}>
              Nova despesa
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <MonthPicker value={month} onChange={(value) => update('mes', value === currentMonth() ? '' : value)} />
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Buscar pela descrição"
            placeholder="Buscar pela descrição"
            className="pl-11"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
            }}
          />
        </div>
      </div>

      <Tabs
        label="Tipo"
        value={kind}
        onChange={(value) => update('tipo', value === 'TODOS' ? '' : value)}
        options={[
          { value: 'TODOS', label: 'Todos' },
          { value: 'DESPESA', label: 'Despesas' },
        ]}
      />

      <div className="my-4 grid gap-3 sm:grid-cols-2">
        <Select aria-label="Situação" value={status} onChange={(e) => update('situacao', e.target.value)}>
          <option value="">Todas as situações</option>
          {STATUS_OPTIONS.filter((value) => kind === 'TODOS' || (value !== 'PREVISTA' && value !== 'RECEBIDA')).map(
            (value) => (
              <option key={value} value={value}>
                {statusFilterLabel[value]}
              </option>
            ),
          )}
        </Select>
        <Select aria-label="Carteira ou cartão" value={where} onChange={(e) => update('onde', e.target.value)}>
          <option value="">Todas as carteiras</option>
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={`account:${a.id}`}>
              {a.name}
              {a.archived ? ' (arquivada)' : ''}
            </option>
          ))}
        </Select>
      </div>

      {items.length > 0 && (
        <dl className="mb-4 flex flex-wrap gap-x-8 gap-y-2 rounded-cartao bg-section px-4 py-3 text-sm">
          <div className="flex gap-2">
            <dt className="text-ink-2">Entradas</dt>
            <dd className="font-semibold">
              <Money value={income} kind="RECEITA" />
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-2">Saídas</dt>
            <dd className="font-semibold">
              <Money value={expenses} kind="DESPESA" />
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-2">Lançamentos</dt>
            <dd className="font-semibold numeros">{items.length}</dd>
          </div>
        </dl>
      )}

      {transactions.isPending && (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando lançamentos">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-cartao" />
          ))}
        </div>
      )}
      {transactions.isError && <ErrorState error={transactions.error} onRetry={() => transactions.refetch()} />}
      {transactions.isSuccess && items.length === 0 && (
        <EmptyState
          title={hasFilters ? 'Nada encontrado com esses filtros' : 'Nenhum lançamento neste mês'}
          description={
            hasFilters ? 'Tente mudar ou limpar os filtros.' : 'Cadastre uma receita ou despesa para começar a acompanhar o mês.'
          }
          action={
            hasFilters ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('')
                  setParams(month === currentMonth() ? {} : { mes: month }, { replace: true })
                }}
              >
                Limpar filtros
              </Button>
            ) : (
              <Button icon={<Plus className="size-5" />} onClick={() => openForm()}>
                Novo lançamento
              </Button>
            )
          }
        />
      )}
      {items.length > 0 && <TransactionList items={items} />}
    </div>
  )
}
