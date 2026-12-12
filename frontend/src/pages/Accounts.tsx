import { Archive, ArchiveRestore, ArrowDownLeft, Banknote, Landmark, Pencil, PiggyBank, Plus, Trash2, Wallet } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'

import { ConfirmDialog, Modal } from '../components/Modal'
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
  Select,
  Skeleton,
} from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useDirty } from '../lib/back'
import { moneyInput, parseMoneyInput, shortDate, today } from '../lib/format'
import { accountTypeLabel, incomeSchedule } from '../lib/labels'
import { useAccounts, useFinanceMutation } from '../lib/queries'
import type { Account, AccountType, Frequency } from '../lib/types'

const typeIcon: Record<AccountType, typeof Landmark> = {
  CORRENTE: Landmark,
  POUPANCA: PiggyBank,
  DINHEIRO: Banknote,
  OUTRA: Wallet,
}

export default function AccountsPage() {
  const accounts = useAccounts()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<Account | null>(null)
  const [deleting, setDeleting] = useState<Account | null>(null)
  const formOpen = params.get('nova') === '1' || editing !== null

  const archive = useFinanceMutation((account: Account) =>
    api.post(`/api/accounts/${account.id}/${account.archived ? 'unarchive' : 'archive'}`),
  )
  const remove = useFinanceMutation((account: Account) => api.delete(`/api/accounts/${account.id}`))

  const list = accounts.data ?? []
  const active = list.filter((a) => !a.archived)
  const archived = list.filter((a) => a.archived)
  const total = active.reduce((sum, a) => sum + a.balance, 0)

  function closeForm() {
    setEditing(null)
    if (params.has('nova')) {
      setParams({}, { replace: true })
    }
  }

  function renderAccount(account: Account) {
    const Icon = typeIcon[account.type]
    return (
      <li key={account.id} className="flex flex-col gap-4 rounded-cartao border border-line bg-surface p-5 shadow-card">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-selected text-accent">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-lg font-semibold">{account.name}</h3>
            <p className="text-sm text-ink-2">
              {account.institution ? `${account.institution} · ` : ''}
              {accountTypeLabel[account.type]}
            </p>
          </div>
          {account.archived && <Badge tone="neutral">Arquivada</Badge>}
        </div>
        <div>
          <p className="text-sm text-ink-2">Saldo calculado</p>
          <p className="text-2xl font-semibold">
            <Money value={account.balance} />
          </p>
          <p className="mt-1 text-xs text-ink-2">
            Saldo informado: <Money value={account.initialBalance} /> em {shortDate(account.balanceDate)}
          </p>
        </div>
        {(account.recurringIncome || account.expectedIncome > 0) && (
          <div className="flex items-start gap-2 rounded-botao bg-section px-3 py-2 text-sm">
            <ArrowDownLeft className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <div className="min-w-0">
              {account.recurringIncome && (
                <p>
                  {account.recurringIncome.description}: <Money value={account.recurringIncome.amount} className="font-semibold" />{' '}
                  {incomeSchedule(account.recurringIncome.frequency, account.recurringIncome.firstDate)}
                </p>
              )}
              {account.expectedIncome > 0 && (
                <p className="text-ink-2">
                  Previsto este mês: <Money value={account.expectedIncome} kind="RECEITA" />
                  {account.nextIncomeDate && ` · próximo em ${shortDate(account.nextIncomeDate)}`}
                </p>
              )}
              <p className="text-xs text-ink-2">Entra no saldo quando você confirmar o recebimento.</p>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1 border-t border-line pt-3">
          <Link
            to={`/lancamentos?onde=account:${account.id}`}
            className="mr-auto px-2 text-sm font-semibold text-accent hover:underline"
          >
            Ver movimentações
          </Link>
          <IconButton label={`Editar ${account.name}`} onClick={() => setEditing(account)}>
            <Pencil className="size-5" />
          </IconButton>
          <IconButton
            label={account.archived ? `Reativar ${account.name}` : `Arquivar ${account.name}`}
            onClick={() =>
              archive.mutate(account, {
                onSuccess: () => toast(account.archived ? 'Carteira reativada.' : 'Carteira arquivada. Ela sai do saldo total.'),
              })
            }
          >
            {account.archived ? <ArchiveRestore className="size-5" /> : <Archive className="size-5" />}
          </IconButton>
          <IconButton label={`Excluir ${account.name}`} onClick={() => setDeleting(account)}>
            <Trash2 className="size-5" />
          </IconButton>
        </div>
      </li>
    )
  }

  return (
    <div>
      <PageHeader
        title="Carteiras"
        description={
          active.length > 0 ? (
            <>
              Saldo total: <Money value={total} className="font-semibold text-ink" />
            </>
          ) : (
            'Onde o seu dinheiro fica: salário, auxílio, trabalhos extras, débito ou espécie.'
          )
        }
        actions={
          <Button icon={<Plus className="size-5" />} onClick={() => setParams({ nova: '1' })}>
            Nova carteira
          </Button>
        }
      />

      {accounts.isPending && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-56 rounded-cartao" />
          ))}
        </div>
      )}
      {accounts.isError && <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />}
      {accounts.isSuccess && list.length === 0 && (
        <EmptyState
          title="Nenhuma carteira cadastrada"
          description="Uma carteira é onde o seu dinheiro entra: a conta do salário, o dinheiro em espécie, um auxílio. Cadastre com o saldo de hoje. Os bancos são só referência: não há conexão com eles."
          action={
            <Button icon={<Plus className="size-5" />} onClick={() => setParams({ nova: '1' })}>
              Cadastrar carteira
            </Button>
          }
        />
      )}
      {active.length > 0 && <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{active.map(renderAccount)}</ul>}
      {archived.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-semibold text-ink-2">Arquivadas</h2>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{archived.map(renderAccount)}</ul>
        </section>
      )}

      {formOpen && <AccountForm key={editing?.id ?? 'nova'} account={editing} onClose={closeForm} />}
      {deleting && deleting.hasMovements && (
        <ConfirmDialog
          open
          title="Esta carteira não pode ser excluída"
          confirmLabel={deleting.archived ? 'Entendi' : 'Arquivar carteira'}
          loading={archive.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            if (deleting.archived) {
              setDeleting(null)
              return
            }
            archive.mutate(deleting, {
              onSuccess: () => {
                toast('Carteira arquivada. Ela sai do saldo total, e o histórico fica guardado.')
                setDeleting(null)
              },
              onError: (e) => toast(e.message, 'danger'),
            })
          }}
        >
          <strong className="text-ink">{deleting.name}</strong> já tem pagamentos ou recebimentos registrados. Excluir
          apagaria o histórico e deixaria os saldos incoerentes. Se você não usa mais esta carteira, arquive: ela sai do
          saldo total e das opções de pagamento, e o histórico continua.
        </ConfirmDialog>
      )}
      {deleting && !deleting.hasMovements && (
        <ConfirmDialog
          open
          danger
          title="Excluir carteira"
          confirmLabel="Excluir"
          loading={remove.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            remove.mutate(deleting, {
              onSuccess: () => {
                toast('Carteira excluída.')
                setDeleting(null)
              },
              onError: (e) => toast(e.message, 'danger'),
            })
          }
        >
          Excluir <strong className="text-ink">{deleting.name}</strong>?
          {deleting.recurringIncome && ' Os recebimentos previstos dela também saem.'} Despesas pendentes ligadas a ela
          continuam, mas ficam sem carteira.
        </ConfirmDialog>
      )}
    </div>
  )
}

const incomeFrequencies: { value: Frequency; label: string }[] = [
  { value: 'MENSAL', label: 'Mensal' },
  { value: 'QUINZENAL', label: 'Quinzenal (a cada 2 semanas)' },
  { value: 'SEMANAL', label: 'Semanal' },
]

function AccountForm({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const toast = useToast()
  const income = account?.recurringIncome
  const [name, setName] = useState(account?.name ?? '')
  const [institution, setInstitution] = useState(account?.institution ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'CORRENTE')
  const [balance, setBalance] = useState(moneyInput(account?.initialBalance))
  // A data do saldo não é perguntada: na criação vale hoje; na edição, a que já estava.
  const balanceDate = account?.balanceDate ?? today()
  const [hasIncome, setHasIncome] = useState(Boolean(income))
  const [incomeAmount, setIncomeAmount] = useState(moneyInput(income?.amount))
  const [incomeDate, setIncomeDate] = useState(income?.firstDate ?? today())
  const [frequency, setFrequency] = useState<Frequency>(income?.frequency ?? 'MENSAL')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mutation = useFinanceMutation((body: unknown) =>
    account ? api.put(`/api/accounts/${account.id}`, body) : api.post('/api/accounts', body),
  )
  const stoppingIncome = Boolean(income) && !hasIncome
  const dirty = useDirty({ name, institution, type, balance, hasIncome, incomeAmount, incomeDate, frequency })

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = parseMoneyInput(balance)
    const incomeValue = parseMoneyInput(incomeAmount)
    const next: Record<string, string> = {}
    if (!name.trim()) next.name = 'Informe o nome da carteira.'
    if (value === null) next.initialBalance = 'Informe o saldo (pode ser 0).'
    if (hasIncome) {
      if (incomeValue === null || incomeValue <= 0) next.incomeAmount = 'Informe quanto você recebe.'
      if (!incomeDate) next.incomeDate = 'Informe quando cai o próximo recebimento.'
      else if (!income && incomeDate < balanceDate) {
        next.incomeDate = 'Use a data do próximo recebimento, de hoje em diante: o que já entrou está no saldo.'
      }
    }
    setErrors(next)
    if (Object.keys(next).length) return
    mutation.mutate(
      {
        name: name.trim(),
        institution,
        type,
        initialBalance: value,
        balanceDate,
        // O recebimento leva o nome da carteira (o servidor usa o nome quando a descrição vem vazia).
        income: hasIncome ? { description: null, amount: incomeValue, date: incomeDate, recurring: true, frequency } : null,
      },
      {
        onSuccess: () => {
          toast(
            stoppingIncome
              ? 'Carteira atualizada. Os recebimentos previstos foram removidos; os já recebidos continuam.'
              : hasIncome && !account
                ? 'Carteira cadastrada. O recebimento aparece como previsto e entra no saldo quando você confirmar.'
                : account
                  ? 'Carteira atualizada.'
                  : 'Carteira cadastrada.',
          )
          onClose()
        },
        onError: (e) => e instanceof ApiError && setErrors({ ...e.fields, form: e.message }),
      },
    )
  }

  const incomeDay = incomeDate ? Number(incomeDate.slice(8, 10)) : null

  return (
    <Modal
      open
      title={account ? 'Editar carteira' : 'Nova carteira'}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-conta" loading={mutation.isPending} loadingText="Salvando…">
            Salvar
          </Button>
        </>
      }
    >
      <form id="form-conta" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {errors.form && (
          <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
            {errors.form}
          </p>
        )}
        {!account && (
          <p className="rounded-botao bg-section px-4 py-3 text-sm text-ink-2">
            Uma carteira é onde o seu dinheiro entra e fica: a conta do salário, um auxílio, os trabalhos extras, o cartão de
            débito ou o dinheiro em espécie.
          </p>
        )}
        <Field label="Nome da carteira" error={errors.name}>
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.name)}
              placeholder="Ex.: Salário trabalho"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Banco" optional help="Onde esse dinheiro está. Só para referência.">
            {(id, d) => (
              <Input
                id={id}
                aria-describedby={d}
                placeholder="Ex.: Banco do Brasil"
                value={institution}
                maxLength={80}
                onChange={(e) => setInstitution(e.target.value)}
              />
            )}
          </Field>
          <Field label="Tipo de carteira">
            {(id) => (
              <Select id={id} value={type} onChange={(e) => setType(e.target.value as AccountType)}>
                {(Object.keys(accountTypeLabel) as AccountType[]).map((value) => (
                  <option key={value} value={value}>
                    {accountTypeLabel[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field
          label={account ? `Saldo informado em ${shortDate(balanceDate)}` : 'Saldo atual'}
          error={errors.initialBalance}
          help={
            account
              ? 'Corrija só se o valor do cadastro estava errado. O que entrou ou saiu depois vem dos lançamentos.'
              : 'Quanto tem hoje nesta carteira. Confira no app do banco.'
          }
        >
          {(id, d) => (
            <MoneyInput
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(errors.initialBalance)}
              placeholder="0,00"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
            />
          )}
        </Field>

        <fieldset className="flex flex-col gap-4 rounded-cartao border border-line p-4">
          <legend className="px-1 text-sm font-semibold">Recebimento regular</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="size-5 accent-[var(--c-brand)]"
              checked={hasIncome}
              onChange={(e) => setHasIncome(e.target.checked)}
            />
            <span>Esta carteira recebe um valor regular (salário, auxílio…)</span>
          </label>
          {stoppingIncome && (
            <p className="text-sm text-ink-2">
              Ao salvar, os recebimentos ainda previstos saem. Os que você já confirmou continuam no histórico.
            </p>
          )}
          {hasIncome && (
            <>
              <div className="grid gap-5 md:grid-cols-2">
                <Field label="Valor que você recebe" error={errors.incomeAmount}>
                  {(id, d) => (
                    <MoneyInput
                      id={id}
                      aria-describedby={d}
                      aria-invalid={Boolean(errors.incomeAmount)}
                      placeholder="0,00"
                      value={incomeAmount}
                      onChange={(e) => setIncomeAmount(e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Frequência">
                  {(id) => (
                    <Select id={id} value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                      {incomeFrequencies.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <Field
                label="Próximo recebimento"
                error={errors.incomeDate}
                help={
                  frequency === 'MENSAL' && incomeDay
                    ? `O dia em que esse dinheiro costuma cair. Repete todo dia ${incomeDay}.`
                    : 'O dia em que esse dinheiro costuma cair.'
                }
              >
                {(id, d) => (
                  <Input
                    id={id}
                    type="date"
                    aria-describedby={d}
                    aria-invalid={Boolean(errors.incomeDate)}
                    value={incomeDate}
                    onChange={(e) => setIncomeDate(e.target.value)}
                  />
                )}
              </Field>
              <p className="text-sm text-ink-2">
                O valor aparece como previsto e só entra no saldo quando você confirmar que recebeu.
                {account && ' Mudanças valem para os próximos recebimentos; os já confirmados não mudam.'}
              </p>
            </>
          )}
          {!hasIncome && !income && (
            <p className="text-sm text-ink-2">Dinheiro avulso, como um Pix ou um trabalho extra, entra em Nova receita.</p>
          )}
        </fieldset>
      </form>
    </Modal>
  )
}
