import { CheckCircle2, AlertCircle } from 'lucide-react'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

interface ToastMessage {
  id: number
  text: string
  tone: 'success' | 'danger'
}

const ToastContext = createContext<(text: string, tone?: 'success' | 'danger') => void>(() => {})

/** Confirmações curtas, anunciadas para leitores de tela. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<ToastMessage[]>([])

  const show = useCallback((text: string, tone: 'success' | 'danger' = 'success') => {
    const id = Date.now() + Math.random()
    setMessages((current) => [...current, { id, text, tone }])
    setTimeout(() => setMessages((current) => current.filter((message) => message.id !== id)), 4000)
  }, [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(6rem+var(--inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 md:bottom-[calc(1.5rem+var(--inset-bottom))]"
      >
        {messages.map((message) => (
          <div
            key={message.id}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-botao bg-tinta px-4 py-3 text-sm font-medium text-creme shadow-card dark:bg-creme dark:text-tinta"
          >
            {message.tone === 'success' ? (
              <CheckCircle2 className="size-5 shrink-0 text-verde" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-5 shrink-0 text-laranja" aria-hidden="true" />
            )}
            {message.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
