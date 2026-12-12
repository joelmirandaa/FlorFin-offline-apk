import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { useBackHandler } from '../lib/back'
import { Button, IconButton } from './ui'

/**
 * Modal acessível com <dialog>: foco preso, fecha com Esc, pelo ✕, tocando fora e pelo voltar do Android.
 * Com `dirty` (formulário com dados não salvos), pergunta antes de descartar.
 * No celular ocupa a tela inteira; no desktop, até 560 px.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  dirty = false,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  dirty?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)

  /** Fechar sem salvar: ✕, Esc, toque fora ou voltar. */
  function requestClose() {
    if (dirty) setConfirmingDiscard(true)
    else onClose()
  }

  // Enquanto a pergunta de descarte está aberta, é ela que recebe o voltar (ela se registra depois, por cima).
  useBackHandler(open, requestClose)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) {
      return
    }
    if (open && !dialog.open) {
      dialog.showModal()
      document.body.style.overflow = 'hidden'
    } else if (!open && dialog.open) {
      dialog.close()
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        // Esc na pergunta de descarte fecha só a pergunta.
        if (event.target === ref.current) requestClose()
      }}
      onClick={(event) => {
        if (event.target === ref.current) {
          requestClose()
        }
      }}
      className="m-0 h-dvh max-h-dvh w-full max-w-full bg-surface pt-[var(--inset-top)] pb-[var(--inset-bottom)] md:pt-0 md:pb-0 text-ink backdrop:bg-noite/55 md:m-auto md:h-auto md:max-h-[90dvh] md:max-w-[560px] md:rounded-modal md:shadow-card"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
            <h2 id={titleId} className="text-[20px]">
              {title}
            </h2>
            <IconButton label="Fechar" onClick={requestClose}>
              <X className="size-5" />
            </IconButton>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <footer className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 md:flex-row md:justify-end">{footer}</footer>}
        </div>
      )}
      {open &&
        confirmingDiscard &&
        createPortal(
          <ConfirmDialog
            open
            danger
            title="Descartar alterações?"
            confirmLabel="Descartar"
            cancelLabel="Continuar editando"
            onClose={() => setConfirmingDiscard(false)}
            onConfirm={() => {
              setConfirmingDiscard(false)
              onClose()
            }}
          >
            Os dados preenchidos ainda não foram salvos e serão perdidos.
          </ConfirmDialog>,
          document.body,
        )}
    </dialog>
  )
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
  loading,
  danger,
  cancelLabel = 'Cancelar',
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onClose: () => void
  loading?: boolean
  danger?: boolean
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-ink-2">{children}</div>
    </Modal>
  )
}
