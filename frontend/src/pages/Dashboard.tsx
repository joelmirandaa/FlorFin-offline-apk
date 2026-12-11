import { AlertTriangle, CalendarClock, Check, CreditCard, Info, Landmark, Pencil, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'

import { CategoryBars } from '../components/CategoryBars'
import { MonthPicker } from '../components/MonthPicker'
import { InvoiceBadge, StatusBadge } from '../components/StatusBadge'
import { Button, EmptyState, ErrorState, Money, Panel, Skeleton } from '../components/ui'
import { useTransactionForm } from '../features/TransactionForm'
import { SettleDialog } from '../features/TransactionList'
import { currentMonth, longDate, monthLabel, shortDate } from '../lib/format'
import { incomeSchedule } from '../lib/labels'
import { useDashboard, useMe } from '../lib/queries'
import type { Dashboard, DisplayStatus, InvoiceStatus, Transaction } from '../lib/types'

function SummaryTile({ label, value, help, kind }: { label: string; value: number; help: string; kind?: 'RECEITA' | 'DESPESA' }) {
  return (
    <div className="flex flex-col rounded-cartao border border-line bg-surface p-4 shadow-card">
      <p className="text-sm font-medium text-ink-2">{label}</p>
      <p className="mt-1 text-xl font-semibold">
        <Money value={value} className={kind === 'RECEITA' ? 'text-success' : kind === 'DESPESA' ? 'text-danger' : ''} />
      </p>
      <p className="mt-1 text-xs text-ink-2">{help}</p>
    </div>
  )
}

function SectionTitle({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        {icon}
        {children}
      </h2>
      {action}
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Carregando o resumo">
      <Skeleton className="h-52 rounded-cartao" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-cartao" />
        ))}
      </div>
      <Skeleton className="h-28 rounded-cartao" />
    </div>
  )
}

/** Primeiro bloco: disponível para gastar, saldo das contas e o que falta pagar no mês. */
function BalanceHero({ data }: { data: Dashboard }) {
  const hasAvailable = data.availableToSpend !== undefined && data.availableToSpend !== null
  return (
    <section
      aria-label="Resumo financeiro"
      className="gradiente-destaque relative overflow-hidden rounded-cartao p-6 text-white shadow-raised md:p-8"
    >
      <p className="text-sm font-semibold tracking-[0.04em] uppercase opacity-90">
        {hasAvailable ? 'Disponível para gastar' : 'Saldo no fim do mês'}
      </p>
      <p className="mt-2 text-[40px] leading-none font-bold md:text-[48px]">
        <Money value={hasAvailable ? data.availableToSpend! : data.projectedEndOfMonth} />
      </p>
      {hasAvailable && (
        <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          <div className="rounded-botao bg-white/10 px-4 py-3">
            <dt className="opacity-90">Saldo atual das carteiras</dt>
            <dd className="text-lg font-semibold">
              <Money value={data.currentBalance} />
            </dd>
          </div>
          <div className="rounded-botao bg-white/10 px-4 py-3">
            <dt className="opacity-90">Dívidas e despesas do mês</dt>
            <dd className="text-lg font-semibold">
              <Money value={data.summary.committed} />
            </dd>
          </div>
        </dl>
      )}
      <p className="mt-4 flex items-start gap-2 text-xs opacity-90">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {hasAvailable
          ? 'Disponível = saldo atual − o que ainda falta pagar até o fim do mês (inclusive atrasos e faturas). Receitas previstas só contam depois de recebidas.'
          : 'Mês encerrado: este é o saldo que as carteiras tinham no último dia.'}
      </p>
    </section>
  )
}

function NextDueCard({ data, onSettle }: { data: Dashboard; onSettle: (tx: Transaction) => void }) {
  const openForm = useTransactionForm()
  const due = data.nextDue
  return (
    <Panel>
      <SectionTitle icon={<CalendarClock className="size-5 text-accent" aria-hidden="true" />}>Próximo vencimento</SectionTitle>
      {!due ? (
        <p className="text-ink-2">Nenhuma conta a pagar por enquanto.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold">{due.description}</p>
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
              Vence em {longDate(due.dueDate)}
              {due.transaction ? (
                <StatusBadge status={due.status as DisplayStatus} />
              ) : (
                <InvoiceBadge status={due.status as InvoiceStatus} />
              )}
            </p>
          </div>
          <Money value={due.amount} className="text-xl font-semibold" />
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {due.transaction ? (
              <>
                <Button size="compact" icon={<Check className="size-4" />} onClick={() => onSettle(due.transaction!)}>
                  Marcar como paga
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  icon={<Pencil className="size-4" />}
                  onClick={() => openForm({ editing: due.transaction })}
                >
                  Editar
                </Button>
              </>
            ) : (
              <Link
                to={`/cartoes/${due.cardId}?fatura=${due.invoiceMonth}`}
                className="inline-flex h-10 items-center rounded-botao border-[1.5px] border-accent px-4 text-sm font-semibold text-accent hover:bg-hover"
              >
                Ver fatura
              </Link>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}

function CardsSection({ data }: { data: Dashboard }) {
  if (data.cards.length === 0) {
    return null
  }
  return (
    <Panel>
      <SectionTitle
        icon={<CreditCard className="size-5 text-accent" aria-hidden="true" />}
        action={
          <Link to="/cartoes" className="text-sm font-semibold text-accent hover:underline">
            Ver cartões
          </Link>
        }
      >
        Cartões e faturas
      </SectionTitle>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.cards.map((card) => {
          const used = Math.max(card.creditLimit - card.availableLimit, 0)
          const percent = card.creditLimit > 0 ? Math.min((used / card.creditLimit) * 100, 100) : 0
          return (
            <li key={card.cardId}>
              <Link
                to={`/cartoes/${card.cardId}?fatura=${card.invoiceMonth}`}
                className="flex h-full flex-col gap-3 rounded-botao border border-line p-4 transition hover:-translate-y-0.5 hover:shadow-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 truncate font-semibold">{card.cardName}</p>
                  <InvoiceBadge status={card.invoiceStatus} />
                </div>
                <div>
                  <p className="text-sm text-ink-2">Fatura · vence {shortDate(card.invoiceDueDate)}</p>
                  <Money value={card.invoiceTotal} className="text-xl font-semibold" />
                </div>
                <div>
                  <div
                    className="h-2 rounded-full bg-section"
                    role="meter"
                    aria-label="Limite usado"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(percent)}
                  >
                    <div className="gradiente-marca h-2 rounded-full" style={{ width: `${percent}%` }} />
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-ink-2">Limite disponível</dt>
                    <dd className="text-right font-semibold">
                      <Money value={card.availableLimit} />
                    </dd>
                    <dt className="text-ink-2">Limite total</dt>
                    <dd className="text-right">
                      <Money value={card.creditLimit} />
                    </dd>
                    {card.futureInstallments > 0 && (
                      <>
                        <dt className="text-ink-2">Parcelas futuras</dt>
                        <dd className="text-right">
                          <Money value={card.futureInstallments} />
                        </dd>
                      </>
                    )}
                  </dl>
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

function AccountsSection({ data }: { data: Dashboard }) {
  return (
    <Panel>
      <SectionTitle
        icon={<Landmark className="size-5 text-accent" aria-hidden="true" />}
        action={
          <Link to="/contas" className="text-sm font-semibold text-accent hover:underline">
            Ver carteiras
          </Link>
        }
      >
        Carteiras
      </SectionTitle>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.accounts.map((account) => (
          <li key={account.id}>
            <Link
              to={`/lancamentos?onde=account:${account.id}`}
              className="flex h-full flex-col gap-2 rounded-botao border border-line p-4 transition hover:-translate-y-0.5 hover:shadow-card"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{account.name}</p>
                {account.institution && <p className="truncate text-sm text-ink-2">{account.institution}</p>}
              </div>
              <div>
                <p className="text-xs text-ink-2">Saldo atual</p>
                <Money value={account.balance} className="text-xl font-semibold" />
              </div>
              {(account.expectedIncome > 0 || account.recurringIncome) && (
                <p className="text-xs text-ink-2">
                  {account.expectedIncome > 0 ? (
                    <>
                      Previsto este mês: <Money value={account.expectedIncome} kind="RECEITA" />
                    </>
                  ) : (
                    account.recurringIncome && (
                      <>
                        Recebe <Money value={account.recurringIncome.amount} />{' '}
                        {incomeSchedule(account.recurringIncome.frequency, account.recurringIncome.firstDate)}
                      </>
                    )
                  )}
                </p>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

export default function DashboardPage() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const month = params.get('mes') ?? currentMonth()
  const dashboard = useDashboard(month)
  const [settling, setSettling] = useState<Transaction | null>(null)

  const firstName = me.data?.name.split(' ')[0] ?? ''
  const isCurrent = month === currentMonth()
  const data = dashboard.data

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] md:text-[32px]">Olá, {firstName}</h1>
          <p className="mt-1 text-ink-2">{isCurrent ? 'Seu mês até agora' : monthLabel(month)}</p>
        </div>
        <MonthPicker
          value={month}
          onChange={(value) => setParams(value === currentMonth() ? {} : { mes: value }, { replace: true })}
        />
      </header>

      {dashboard.isPending && <DashboardSkeleton />}
      {dashboard.isError && <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />}

      {data && !data.hasAccounts && (
        <Panel>
          <EmptyState
            title="Seu jardim ainda está vazio"
            description="Comece cadastrando suas carteiras: onde você recebe o salário, um auxílio ou o dinheiro em espécie, com o saldo de hoje. Depois, suas despesas."
            action={
              <Link
                to="/contas?nova=1"
                className="inline-flex h-12 items-center gap-2 rounded-botao bg-brand px-5 font-semibold text-on-brand hover:bg-brand-hover"
              >
                <Plus className="size-5" aria-hidden="true" />
                Cadastrar carteira
              </Link>
            }
          />
        </Panel>
      )}

      {data && data.hasAccounts && (
        <>
          {data.overdue.length > 0 && (
            <div className="flex items-start gap-3 rounded-botao border-l-4 border-danger bg-danger-bg px-4 py-3 text-danger" role="status">
              <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
              <p className="text-sm font-medium">
                {data.overdue.length === 1
                  ? `${data.overdue[0].description} venceu em ${shortDate(data.overdue[0].date)}. Quer marcar como paga?`
                  : `${data.overdue.length} contas estão atrasadas.`}{' '}
                <Link to="/lancamentos?situacao=ATRASADA" className="underline underline-offset-2">
                  Ver atrasadas
                </Link>
              </p>
            </div>
          )}

          <BalanceHero data={data} />

          <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
            <SummaryTile
              label="Receitas recebidas"
              value={data.summary.incomeReceived}
              kind="RECEITA"
              help="Já entraram nas carteiras."
            />
            <SummaryTile label="Receitas previstas" value={data.summary.incomeExpected} help="Ainda vão entrar." />
            <SummaryTile
              label="Despesas pagas"
              value={data.summary.expensesPaid}
              kind="DESPESA"
              help="Já saíram das carteiras."
            />
            <SummaryTile
              label="Despesas comprometidas"
              value={data.summary.expensesPending}
              help="Vencem neste mês e ainda não foram pagas."
            />
          </div>

          <NextDueCard data={data} onSettle={setSettling} />
          <CardsSection data={data} />
          <AccountsSection data={data} />

          <Panel>
            <h2 className="mb-4 text-lg font-semibold">Para onde foi seu dinheiro?</h2>
            {data.expensesByCategory.length === 0 ? (
              <p className="text-ink-2">Nenhuma despesa neste mês.</p>
            ) : (
              <CategoryBars items={data.expensesByCategory} />
            )}
          </Panel>
        </>
      )}

      {settling && <SettleDialog tx={settling} onClose={() => setSettling(null)} />}
    </div>
  )
}
