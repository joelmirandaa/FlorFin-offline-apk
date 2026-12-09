import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { LogoSimbolo, LogoTipografico } from '../components/Logo'
import { Alert, Button, Field, Input } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { keys } from '../lib/queries'
import type { Me } from '../lib/types'

/**
 * Primeiro uso do app: só pede o nome. Não há conta nem senha (os dados ficam no aparelho). Depois disso o
 * tutorial de primeiro acesso abre sozinho.
 */
export function WelcomePage() {
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError('Informe seu nome.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      client.setQueryData(keys.me, await api.patch<Me>('/api/auth/me', { name }))
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.name ?? e.message) : 'Não foi possível salvar.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="grid min-h-dvh pt-[var(--inset-top)] pb-[var(--inset-bottom)] md:grid-cols-2">
      <div className="brilho-cobre hidden flex-col items-center justify-center gap-8 p-12 text-creme md:flex">
        <img src="/brand/a-stacked-dark-transparente.svg" alt="FlorFin" className="w-80" />
        <p className="max-w-xs text-center text-lg">O dinheiro que floresce.</p>
      </div>
      <main className="flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex flex-col items-center gap-3 md:hidden">
            <LogoSimbolo className="size-28" />
            <LogoTipografico className="h-8" />
          </div>
          <div className="mb-6 hidden md:block">
            <LogoSimbolo className="size-14" />
          </div>
          <h1 className="text-[28px] md:text-[32px]">Vamos plantar sua primeira flor.</h1>
          <p className="mt-2 text-ink-2">Como podemos te chamar?</p>
          <form onSubmit={submit} noValidate className="mt-8 flex flex-col gap-5">
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label="Nome">
              {(id, describedBy) => (
                <Input
                  id={id}
                  autoComplete="name"
                  aria-describedby={describedBy}
                  aria-invalid={Boolean(error)}
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" full loading={loading} loadingText="Salvando…">
              Continuar
            </Button>
          </form>
        </div>
      </main>
    </div>
  )
}
