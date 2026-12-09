import { Fingerprint } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { LogoSimbolo, LogoTipografico } from '../components/Logo'
import { ConfirmDialog } from '../components/Modal'
import { Alert, Button, Field, Input, Skeleton } from '../components/ui'
import { api, ApiError, flushData } from '../lib/api'
import { isBiometricAvailable, verifyBiometric } from '../lib/biometric'
import { useLockState } from '../lib/queries'

/** Tempo fora do app (em segundo plano) depois do qual ele pede o PIN de novo. */
const RELOCK_AFTER_MS = 60_000

/** Campo de PIN: só números, escondido, sem sugestões do teclado. */
export function PinInput(props: {
  id: string
  value: string
  onChange: (value: string) => void
  describedBy?: string
  invalid?: boolean
  autoFocus?: boolean
}) {
  return (
    <Input
      id={props.id}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={8}
      aria-describedby={props.describedBy}
      aria-invalid={props.invalid}
      autoFocus={props.autoFocus}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value.replace(/\D/g, ''))}
      className="text-center text-xl tracking-[0.4em]"
    />
  )
}

/**
 * Com o bloqueio ligado, mostra a tela de PIN ao abrir o app e ao voltar depois de um tempo fora. Ligar o bloqueio
 * no perfil não tranca o app na hora: só a partir da próxima abertura.
 */
export function AppLockGate({ children }: { children: ReactNode }) {
  const lock = useLockState()
  const [unlocked, setUnlocked] = useState<boolean | null>(null)
  const hiddenAt = useRef<number | null>(null)
  const enabled = lock.data?.enabled ?? false

  if (unlocked === null && lock.data) {
    setUnlocked(!lock.data.enabled)
  }

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now()
      } else if (hiddenAt.current !== null) {
        if (enabled && Date.now() - hiddenAt.current >= RELOCK_AFTER_MS) setUnlocked(false)
        hiddenAt.current = null
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [enabled])

  if (lock.isPending || (lock.data && unlocked === null)) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Skeleton className="h-12 w-48" />
      </div>
    )
  }
  if (lock.data?.enabled && !unlocked) {
    return <LockScreen biometric={lock.data.biometric} onUnlock={() => setUnlocked(true)} />
  }
  return children
}

function LockScreen({ biometric, onUnlock }: { biometric: boolean; onUnlock: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [canUseBiometric, setCanUseBiometric] = useState(false)
  const [forgot, setForgot] = useState(false)

  const tryBiometric = useCallback(async () => {
    if (await verifyBiometric()) onUnlock()
  }, [onUnlock])

  useEffect(() => {
    if (!biometric) return
    let active = true
    void isBiometricAvailable().then((available) => {
      if (!active) return
      setCanUseBiometric(available)
      if (available) void tryBiometric()
    })
    return () => {
      active = false
    }
  }, [biometric, tryBiometric])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pin.length < 4) {
      setError('Digite seu PIN de 4 a 8 números.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      await api.post('/api/lock/verify', { pin })
      onUnlock()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível conferir o PIN.')
      setPin('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-6 pt-[calc(2.5rem+var(--inset-top))] pb-[calc(2.5rem+var(--inset-bottom))]">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center gap-3">
          <LogoSimbolo className="size-24" />
          <LogoTipografico className="h-7" />
        </div>
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <h1 className="text-center text-[24px]">Digite seu PIN</h1>
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="PIN">
            {(id, describedBy) => (
              <PinInput id={id} value={pin} onChange={setPin} describedBy={describedBy} invalid={Boolean(error)} autoFocus={!biometric} />
            )}
          </Field>
          <Button type="submit" full loading={loading} loadingText="Conferindo…">
            Desbloquear
          </Button>
          {canUseBiometric && (
            <Button variant="secondary" full icon={<Fingerprint className="size-5" />} onClick={() => void tryBiometric()}>
              Usar digital
            </Button>
          )}
          <button type="button" onClick={() => setForgot(true)} className="mx-auto min-h-11 text-sm font-medium text-accent hover:underline">
            Esqueci meu PIN
          </button>
        </form>
      </div>
      <ForgotPinDialog open={forgot} onClose={() => setForgot(false)} />
    </main>
  )
}

/** Sem o PIN não há como entrar: a saída é apagar os dados deste aparelho e restaurar um backup, se houver. */
function ForgotPinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function wipe() {
    if (confirm !== 'APAGAR') {
      setError('Digite APAGAR para confirmar.')
      return
    }
    setLoading(true)
    try {
      await api.delete('/api/data')
      await flushData()
      window.location.replace('/')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível apagar.')
      setLoading(false)
    }
  }

  return (
    <ConfirmDialog open={open} danger title="Esqueci meu PIN" confirmLabel="Apagar e recomeçar" loading={loading} onClose={onClose} onConfirm={() => void wipe()}>
      <div className="flex flex-col gap-4 text-ink">
        <p className="text-ink-2">
          O PIN não pode ser recuperado. Para voltar a usar o app, é preciso apagar todos os dados deste aparelho. Se você
          tem um backup, depois é só restaurar em Perfil → Backup.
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
  )
}
