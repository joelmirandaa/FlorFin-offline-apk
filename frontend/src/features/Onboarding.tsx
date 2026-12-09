import { useQueryClient } from '@tanstack/react-query'
import { ArrowDownLeft, BarChart3, CalendarDays, CreditCard, Landmark, ReceiptText, Sprout } from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'

import { Modal } from '../components/Modal'
import { Button, cx } from '../components/ui'
import { api } from '../lib/api'
import { keys, useMe } from '../lib/queries'
import type { Me } from '../lib/types'

const STEPS: { title: string; text: string; icon: typeof Landmark }[] = [
  {
    title: 'Cadastre suas contas',
    text: 'Aqui você adiciona suas contas bancárias, informa onde recebe seu dinheiro e configura os recebimentos recorrentes.',
    icon: Landmark,
  },
  {
    title: 'Cadastre seus cartões',
    text: 'Aqui você adiciona seus cartões de crédito, acompanha seus limites e controla suas faturas.',
    icon: CreditCard,
  },
  {
    title: 'Registre suas despesas',
    text: 'Aqui você cadastra suas contas mensais, compras, assinaturas e outros compromissos financeiros.',
    icon: ReceiptText,
  },
  {
    title: 'Adicione suas receitas',
    text: 'Aqui você registra seu salário e qualquer dinheiro extra que receber durante o mês.',
    icon: ArrowDownLeft,
  },
  {
    title: 'Acompanhe seu calendário',
    text: 'Aqui você acompanha suas despesas, identifica o que já foi pago e visualiza o que ainda precisa pagar.',
    icon: CalendarDays,
  },
  {
    title: 'Consulte seus relatórios',
    text: 'Aqui você acompanha seus gastos, receitas e a evolução da sua organização financeira.',
    icon: BarChart3,
  },
]

const TutorialContext = createContext<() => void>(() => {})

/** Abre o tutorial de novo (ajuda e perfil). */
export function useOpenTutorial() {
  return useContext(TutorialContext)
}

/**
 * Tutorial de primeiro acesso: aparece sozinho no primeiro uso do app e pode ser aberto de novo pela
 * ajuda. Concluir ou pular fica registrado no banco do aparelho, para não reaparecer.
 */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const me = useMe()
  const client = useQueryClient()
  const navigate = useNavigate()
  const [manualOpen, setManualOpen] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [step, setStep] = useState(0)

  const firstAccess = me.data !== undefined && !me.data.tutorialCompleted && !dismissed
  const open = manualOpen || firstAccess
  const done = step === STEPS.length

  function finish(goHome: boolean) {
    setManualOpen(false)
    setDismissed(true)
    setStep(0)
    if (me.data && !me.data.tutorialCompleted) {
      api
        .post<Me>('/api/auth/me/tutorial')
        .then((updated) => client.setQueryData(keys.me, updated))
        .catch(() => undefined)
    }
    if (goHome) {
      navigate('/')
    }
  }

  const current = STEPS[step]
  const Icon = done ? Sprout : current.icon

  return (
    <TutorialContext.Provider
      value={() => {
        setStep(0)
        setManualOpen(true)
      }}
    >
      {children}
      {open && (
        <Modal
          open
          title={done ? 'Tudo pronto!' : `Boas-vindas à FlorFin · ${step + 1} de ${STEPS.length}`}
          onClose={() => finish(false)}
          footer={
            done ? (
              <Button onClick={() => finish(true)}>Ir para o início</Button>
            ) : (
              <>
                <Button variant="tertiary" className="md:mr-auto" onClick={() => finish(false)}>
                  Pular tutorial
                </Button>
                {step > 0 && (
                  <Button variant="secondary" onClick={() => setStep(step - 1)}>
                    Voltar
                  </Button>
                )}
                <Button onClick={() => setStep(step + 1)}>{step === STEPS.length - 1 ? 'Concluir' : 'Avançar'}</Button>
              </>
            )
          }
        >
          <div className="flex flex-col items-center gap-4 py-4 text-center" aria-live="polite">
            <span className="gradiente-botao inline-flex size-16 items-center justify-center rounded-full text-white shadow-raised">
              <Icon className="size-8" aria-hidden="true" />
            </span>
            <h3 className="text-xl font-semibold">{done ? 'Seu jardim está pronto para florescer' : current.title}</h3>
            <p className="max-w-sm text-ink-2">
              {done
                ? 'Comece cadastrando suas contas. Você pode rever este tutorial quando quiser, pelo botão de ajuda.'
                : current.text}
            </p>
            {!done && (
              <ol className="mt-2 flex gap-2" aria-label="Etapas">
                {STEPS.map((item, index) => (
                  <li
                    key={item.title}
                    aria-current={index === step ? 'step' : undefined}
                    className={cx('h-2 rounded-full transition-all', index === step ? 'w-6 bg-brand' : 'w-2 bg-line')}
                  >
                    <span className="sr-only">{item.title}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Modal>
      )}
    </TutorialContext.Provider>
  )
}
