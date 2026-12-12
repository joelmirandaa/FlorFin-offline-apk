/**
 * Botão voltar: o do Android (botão ou gesto) e os de dentro do app seguem a mesma regra.
 * 1. Se há algo aberto por cima (modal, formulário, menu), o voltar fecha isso primeiro: o mais recente antes.
 * 2. Senão, volta para a tela anterior no histórico de navegação.
 * 3. Na tela inicial, sem nada aberto, pede confirmação para sair (só no Android).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

type Handler = () => void

/** Elementos abertos por cima da tela, do mais antigo para o mais recente. */
const stack: Array<{ current: Handler }> = []

/**
 * Enquanto `active`, o voltar chama `handler` em vez de sair da tela. Use em modais, menus e painéis
 * (o handler normalmente fecha o elemento, ou pergunta antes de descartar um formulário).
 */
export function useBackHandler(active: boolean, handler: Handler): void {
  const ref = useRef(handler)
  useLayoutEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!active) return
    const entry = { current: () => ref.current() }
    stack.push(entry)
    return () => {
      const index = stack.lastIndexOf(entry)
      if (index >= 0) stack.splice(index, 1)
    }
  }, [active])
}

/** Fecha o elemento aberto mais recente. Devolve false se não havia nada aberto. */
export function closeTopmost(): boolean {
  const top = stack.at(-1)
  if (!top) return false
  top.current()
  return true
}

/** O React Router guarda a posição no histórico em `history.state.idx`: maior que zero, há tela anterior no app. */
export function hasPreviousScreen(): boolean {
  const state = window.history.state as { idx?: number } | null
  return typeof state?.idx === 'number' && state.idx > 0
}

/**
 * Volta para a tela anterior. Sem tela anterior no app (ex.: abriu direto numa tela interna), vai para `fallback`
 * substituindo a atual, para o voltar seguinte não reabrir esta tela.
 */
export function useGoBack() {
  const navigate = useNavigate()
  return useCallback(
    (fallback = '/') => {
      if (hasPreviousScreen()) void navigate(-1)
      else void navigate(fallback, { replace: true })
    },
    [navigate],
  )
}

/**
 * Diz se os valores de um formulário mudaram desde que ele abriu. Passe o resultado em `dirty` do Modal.
 * Compara por JSON: serve para os valores simples (texto, número, booleano) dos formulários.
 */
export function useDirty(values: unknown): boolean {
  const [initial] = useState(() => JSON.stringify(values))
  return JSON.stringify(values) !== initial
}
