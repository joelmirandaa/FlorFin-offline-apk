import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { ConfirmDialog, Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Alert, Button, Field, IconButton, Input, PageHeader, Panel, Select, Tabs } from '../components/ui'
import { PinInput } from '../features/AppLock'
import { useOpenTutorial } from '../features/Onboarding'
import { api, ApiError, flushData } from '../lib/api'
import { readBackupFile, saveBackupFile } from '../lib/backupFile'
import { isBiometricAvailable, verifyBiometric } from '../lib/biometric'
import { usePrefs, type Theme } from '../lib/prefs'
import { keys, useCategories, useLockState, useMe, type LockState } from '../lib/queries'
import type { Category, Kind, Me } from '../lib/types'

export default function ProfilePage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Perfil e configurações" />
      <PersonalData />
      <Preferences />
      <Categories />
      <LockPanel />
      <BackupPanel />
      <DangerZone />
    </div>
  )
}

function PersonalData() {
  const me = useMe()
  const client = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState(me.data?.name ?? '')
  const mutation = useMutation({
    mutationFn: () => api.patch<Me>('/api/auth/me', { name }),
    onSuccess: (data) => {
      client.setQueryData(keys.me, data)
      toast('Nome atualizado.')
    },
  })
  return (
    <Panel>
      <h2 className="mb-4 text-lg font-semibold">Dados pessoais</h2>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) mutation.mutate()
        }}
      >
        <Field label="Nome" error={mutation.error?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div>
          <Button type="submit" loading={mutation.isPending} loadingText="Salvando…">
            Salvar
          </Button>
        </div>
      </form>
    </Panel>
  )
}

function Preferences() {
  const { theme, setTheme, hideValuesDefault, setHideValuesDefault } = usePrefs()
  const openTutorial = useOpenTutorial()
  return (
    <Panel>
      <h2 className="mb-4 text-lg font-semibold">Preferências</h2>
      <div className="flex flex-col gap-5">
        <Field label="Tema">
          {(id) => (
            <Select id={id} value={theme} onChange={(e) => setTheme(e.target.value as Theme)} className="max-w-xs">
              <option value="auto">Automático (igual ao aparelho)</option>
              <option value="claro">Claro</option>
              <option value="escuro">Escuro</option>
            </Select>
          )}
        </Field>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-[var(--c-brand)]"
            checked={hideValuesDefault}
            onChange={(e) => setHideValuesDefault(e.target.checked)}
          />
          Ocultar valores ao abrir o app
        </label>
        <div>
          <Button variant="secondary" onClick={openTutorial}>
            Ver o tutorial de novo
          </Button>
        </div>
      </div>
    </Panel>
  )
}

function Categories() {
  const categories = useCategories()
  const client = useQueryClient()
  const toast = useToast()
  const [kind, setKind] = useState<Kind>('DESPESA')
  const [editing, setEditing] = useState<Category | 'nova' | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const remove = useMutation({
    mutationFn: (category: Category) => api.delete(`/api/categories/${category.id}`),
    onSuccess: () => {
      client.invalidateQueries()
      toast('Categoria excluída.')
      setDeleting(null)
    },
  })
  const list = (categories.data ?? []).filter((c) => c.kind === kind)

  return (
    <Panel>
      <div className="mb-2 flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Categorias</h2>
        <Button variant="secondary" size="compact" icon={<Plus className="size-4" />} onClick={() => setEditing('nova')}>
          Nova categoria
        </Button>
      </div>
      <Tabs
        label="Tipo de categoria"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'DESPESA', label: 'Despesas' },
          { value: 'RECEITA', label: 'Receitas' },
        ]}
      />
      <ul className="mt-2 divide-y divide-line">
        {list.map((category) => (
          <li key={category.id} className="flex items-center gap-2 py-1.5">
            <span className="flex-1">{category.name}</span>
            <IconButton label={`Renomear ${category.name}`} onClick={() => setEditing(category)}>
              <Pencil className="size-4" />
            </IconButton>
            <IconButton label={`Excluir ${category.name}`} onClick={() => setDeleting(category)}>
              <Trash2 className="size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
      {editing && (
        <CategoryForm
          category={editing === 'nova' ? null : editing}
          kind={kind}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          danger
          title="Excluir categoria"
          confirmLabel="Excluir"
          loading={remove.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting)}
        >
          Excluir <strong className="text-ink">{deleting.name}</strong>? Os lançamentos dessa categoria ficam sem
          categoria.
        </ConfirmDialog>
      )}
    </Panel>
  )
}

function CategoryForm({ category, kind, onClose }: { category: Category | null; kind: Kind; onClose: () => void }) {
  const client = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState(category?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: () =>
      category
        ? api.put(`/api/categories/${category.id}`, { name })
        : api.post('/api/categories', { name, kind }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: keys.categories })
      toast(category ? 'Categoria renomeada.' : 'Categoria criada.')
      onClose()
    },
    onError: (e) => setError(e.message),
  })
  return (
    <Modal
      open
      title={category ? 'Renomear categoria' : kind === 'RECEITA' ? 'Nova categoria de receita' : 'Nova categoria de despesa'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-categoria" loading={mutation.isPending}>
            Salvar
          </Button>
        </>
      }
    >
      <form
        id="form-categoria"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) {
            setError('Informe o nome.')
            return
          }
          mutation.mutate()
        }}
      >
        <Field label="Nome" error={error ?? undefined}>
          {(id, d) => (
            <Input id={id} aria-describedby={d} aria-invalid={Boolean(error)} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
      </form>
    </Modal>
  )
}

type PinMode = 'criar' | 'trocar' | 'desligar'

function LockPanel() {
  const lock = useLockState()
  const client = useQueryClient()
  const toast = useToast()
  const [mode, setMode] = useState<PinMode | null>(null)
  const [canUseBiometric, setCanUseBiometric] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const enabled = lock.data?.enabled ?? false

  useEffect(() => {
    void isBiometricAvailable().then(setCanUseBiometric)
  }, [])

  async function toggleBiometric(on: boolean) {
    setError(null)
    // Confirma a digital antes de ligar, para não ligar algo que não funciona neste celular.
    if (on && !(await verifyBiometric('Confirme sua digital para usá-la no desbloqueio'))) return
    try {
      client.setQueryData(keys.lock, await api.patch<LockState>('/api/lock', { biometric: on }))
      toast(on ? 'Desbloqueio com a digital ligado.' : 'Desbloqueio com a digital desligado.')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.')
    }
  }

  return (
    <Panel>
      <h2 className="text-lg font-semibold">Bloqueio do app</h2>
      <p className="mt-1 mb-4 text-ink-2">
        {enabled
          ? 'Ligado: o app pede o PIN ao abrir e quando você volta depois de mais de 1 minuto fora.'
          : 'Peça um PIN para abrir o app, para ninguém ver suas finanças se pegar seu celular.'}
      </p>
      {error && (
        <div className="mb-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      )}
      {enabled && canUseBiometric && (
        <label className="mb-4 flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-[var(--c-brand)]"
            checked={lock.data?.biometric ?? false}
            onChange={(e) => void toggleBiometric(e.target.checked)}
          />
          Desbloquear com a digital
        </label>
      )}
      <div className="flex flex-wrap gap-3">
        {enabled ? (
          <>
            <Button variant="secondary" onClick={() => setMode('trocar')}>
              Trocar PIN
            </Button>
            <Button variant="secondary" onClick={() => setMode('desligar')}>
              Desligar bloqueio
            </Button>
          </>
        ) : (
          <Button onClick={() => setMode('criar')}>Criar PIN</Button>
        )}
      </div>
      {mode && <PinDialog mode={mode} onClose={() => setMode(null)} />}
    </Panel>
  )
}

const PIN_TITLES: Record<PinMode, string> = { criar: 'Criar PIN', trocar: 'Trocar PIN', desligar: 'Desligar bloqueio' }

function PinDialog({ mode, onClose }: { mode: PinMode; onClose: () => void }) {
  const client = useQueryClient()
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [pin, setPin] = useState('')
  const [repeat, setRepeat] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const asksCurrent = mode !== 'criar'
  const asksNew = mode !== 'desligar'

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const next: Record<string, string> = {}
    if (asksCurrent && current.length < 4) next.current = 'Digite o PIN atual.'
    if (asksNew && !/^\d{4,8}$/.test(pin)) next.pin = 'Use de 4 a 8 números.'
    else if (asksNew && pin !== repeat) next.repeat = 'Os dois PINs não são iguais.'
    setErrors(next)
    setError(null)
    if (Object.keys(next).length) return
    setLoading(true)
    try {
      const state =
        mode === 'desligar'
          ? await api.delete<LockState>('/api/lock', { pin: current })
          : await api.put<LockState>('/api/lock/pin', { pin, currentPin: asksCurrent ? current : undefined })
      client.setQueryData(keys.lock, state)
      toast(mode === 'criar' ? 'PIN criado. O app vai pedir o PIN na próxima vez que abrir.' : mode === 'trocar' ? 'PIN trocado.' : 'Bloqueio desligado.')
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.')
      if (e instanceof ApiError) setErrors(e.fields)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      open
      title={PIN_TITLES[mode]}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={loading} loadingText="Salvando…" variant={mode === 'desligar' ? 'danger' : 'primary'} onClick={() => void submit()}>
            {mode === 'desligar' ? 'Desligar' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-5" onSubmit={(e) => void submit(e)} noValidate>
        {mode === 'criar' && (
          <p className="text-ink-2">
            Guarde bem o PIN: ele não pode ser recuperado. Se esquecer, só apagando os dados do aparelho (e restaurando um
            backup, se tiver).
          </p>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {asksCurrent && (
          <Field label="PIN atual" error={errors.current}>
            {(id, d) => <PinInput id={id} value={current} onChange={setCurrent} describedBy={d} invalid={Boolean(errors.current)} autoFocus />}
          </Field>
        )}
        {asksNew && (
          <>
            <Field label={mode === 'trocar' ? 'Novo PIN' : 'PIN'} help="De 4 a 8 números." error={errors.pin}>
              {(id, d) => <PinInput id={id} value={pin} onChange={setPin} describedBy={d} invalid={Boolean(errors.pin)} autoFocus={!asksCurrent} />}
            </Field>
            <Field label="Repita o PIN" error={errors.repeat}>
              {(id, d) => <PinInput id={id} value={repeat} onChange={setRepeat} describedBy={d} invalid={Boolean(errors.repeat)} />}
            </Field>
          </>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

function BackupPanel() {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState(false)
  const [pending, setPending] = useState<{ name: string; data: unknown } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const restore = useMutation({
    mutationFn: (data: unknown) => api.post('/api/backup', data),
    // Recarrega o app do zero com os dados restaurados.
    onSuccess: async () => {
      await flushData()
      window.location.replace('/')
    },
    onError: (e) => {
      setPending(null)
      setError(e instanceof ApiError ? e.message : 'Não foi possível restaurar o backup.')
    },
  })

  async function exportData() {
    setExporting(true)
    setError(null)
    try {
      await saveBackupFile(await api.get('/api/backup'))
      toast('Backup gerado.')
    } catch (e) {
      console.error('Falha ao gerar o backup', e)
      setError(e instanceof ApiError ? e.message : 'Não foi possível gerar o backup.')
    } finally {
      setExporting(false)
    }
  }

  async function pickFile(file: File | undefined) {
    if (input.current) input.current.value = ''
    if (!file) return
    setError(null)
    const data = await readBackupFile(file)
    if (data === null) {
      setError('Este arquivo não é um backup válido da FlorFin.')
      return
    }
    setPending({ name: file.name, data })
  }

  return (
    <Panel>
      <h2 className="text-lg font-semibold">Backup</h2>
      <p className="mt-1 mb-4 text-ink-2">
        Seus dados ficam só neste aparelho. Gere um backup de vez em quando e guarde fora do celular (Drive, e-mail,
        WhatsApp): se você trocar de celular ou desinstalar o app, é com ele que os dados voltam.
      </p>
      {error && (
        <div className="mb-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button icon={<Download className="size-5" />} loading={exporting} loadingText="Gerando…" onClick={exportData}>
          Gerar backup
        </Button>
        <Button variant="secondary" icon={<Upload className="size-5" />} onClick={() => input.current?.click()}>
          Restaurar backup
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => void pickFile(e.target.files?.[0])}
        />
      </div>
      <ConfirmDialog
        open={pending !== null}
        danger
        title="Restaurar backup"
        confirmLabel="Restaurar"
        loading={restore.isPending}
        onClose={() => setPending(null)}
        onConfirm={() => pending && restore.mutate(pending.data)}
      >
        <p className="text-ink-2">
          Os dados de agora serão trocados pelos do arquivo <strong className="text-ink">{pending?.name}</strong>. O
          que foi cadastrado depois desse backup será perdido.
        </p>
      </ConfirmDialog>
    </Panel>
  )
}

function DangerZone() {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: () => api.delete('/api/data'),
    // Recarrega o app do zero: volta para as boas-vindas, com o tutorial de primeiro acesso.
    onSuccess: async () => {
      await flushData()
      window.location.replace('/')
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Não foi possível apagar.'),
  })

  return (
    <Panel className="border-danger/40">
      <h2 className="text-lg font-semibold">Apagar todos os dados</h2>
      <p className="mt-1 mb-4 text-ink-2">
        Apaga tudo o que está guardado neste aparelho: carteiras, cartões, lançamentos, parcelamentos, faturas e categorias
        criadas. O app volta a ficar como recém-instalado.
      </p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Apagar todos os dados
      </Button>
      <ConfirmDialog
        open={open}
        danger
        title="Apagar todos os dados"
        confirmLabel="Apagar para sempre"
        loading={mutation.isPending}
        onClose={() => setOpen(false)}
        onConfirm={() => {
          if (confirm !== 'APAGAR') {
            setError('Digite APAGAR para confirmar.')
            return
          }
          mutation.mutate()
        }}
      >
        <div className="flex flex-col gap-4 text-ink">
          <p className="text-ink-2">
            Os dados ficam só neste aparelho: depois de apagados, não há como recuperar.
          </p>
          {error && (
            <p role="alert" className="rounded-botao bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <Field label='Digite "APAGAR" para confirmar'>
            {(id) => <Input id={id} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}
          </Field>
        </div>
      </ConfirmDialog>
    </Panel>
  )
}
