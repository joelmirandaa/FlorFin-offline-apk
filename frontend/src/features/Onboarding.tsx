import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CreditCard,
  Home,
  Layers,
  ReceiptText,
  Wallet,
} from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'

import { Modal } from '../components/Modal'
import { Button, cx } from '../components/ui'
import { api } from '../lib/api'
import { keys, useMe } from '../lib/queries'
import type { Me } from '../lib/types'

/** Um passo por função: o que ela faz (text) e como usar (how). No celular, o que não está na barra fica em "Mais". */
const STEPS: { title: string; text: string; how: string; icon: typeof Wallet }[] = [
  {
    title: 'Início: seu mês num olhar',
    text: 'O Início mostra quanto você tem nas carteiras, quanto já está comprometido com contas e faturas e quanto ainda pode gastar no mês.',
    how: 'É a primeira tela da barra de baixo. Use as setas no topo para ver outros meses.',
    icon: Home,
  },
  {
    title: 'Carteiras: onde seu dinheiro fica',
    text: 'Uma carteira é onde o seu dinheiro entra e fica. Você já começa com duas: Dinheiro em espécie e Salário. Crie outras para um auxílio, trabalhos extras ou o cartão de débito.',
    how: 'Abra Carteiras (no celular, em Mais), toque no lápis de uma carteira e informe o saldo de hoje.',
    icon: Wallet,
  },
  {
    title: 'Salário e auxílio entram sozinhos',
    text: 'Na carteira que recebe um valor regular, marque "Esta carteira recebe um valor regular" e informe quanto, a frequência e o dia em que costuma cair.',
    how: 'Todo mês o valor aparece como previsto. Quando cair, confirme o recebimento e ele soma no saldo.',
    icon: Wallet,
  },
  {
    title: 'Lançamentos: tudo que entra e sai',
    text: 'O botão + no centro da barra abre os seus Lançamentos: a lista do mês com despesas e receitas, o que já foi pago e o que falta.',
    how: 'Lá em cima estão os botões Nova despesa e Nova receita. Toque num lançamento para editar ou marcar como pago.',
    icon: ReceiptText,
  },
  {
    title: 'Despesas: contas, compras e assinaturas',
    text: 'Registre cada gasto com o valor, o vencimento e de onde o dinheiro sai: uma carteira ou um cartão de crédito.',
    how: 'Conta que se repete, como internet ou aluguel? Escolha a repetição e os próximos meses já aparecem.',
    icon: ArrowUpRight,
  },
  {
    title: 'Receitas: dinheiro avulso',
    text: 'Recebeu um Pix, fez um trabalho extra ou vendeu algo? Registre como receita, com a data em que recebeu e a carteira onde o dinheiro entrou.',
    how: 'O valor soma no saldo na hora. Salário e auxílio não entram aqui: eles vêm da carteira.',
    icon: ArrowDownLeft,
  },
  {
    title: 'Cartões de crédito',
    text: 'Cadastre o cartão com o nome do banco (Nubank, PicPay, Banco do Brasil…), o limite e os dias de fechamento e vencimento.',
    how: 'Em Cartões (no celular, em Mais) você acompanha o limite disponível e cada fatura. Compras no cartão só saem da carteira quando você paga a fatura.',
    icon: CreditCard,
  },
  {
    title: 'Parcelamentos',
    text: 'Comprou parcelado? Informe o total e o número de parcelas e a FlorFin distribui cada parcela no mês certo.',
    how: 'Fica na barra de baixo, ao lado do Início. Lá você vê quanto já pagou e quanto falta.',
    icon: Layers,
  },
  {
    title: 'Calendário',
    text: 'Veja dia a dia o que vence, o que você vai receber e o que já foi pago.',
    how: 'Fica na barra de baixo. Toque num dia para ver os lançamentos dele.',
    icon: CalendarDays,
  },
  {
    title: 'Relatórios',
    text: 'Descubra para onde vai o seu dinheiro: gastos por categoria e a evolução de receitas e despesas mês a mês.',
    how: 'Abra Relatórios (no celular, em Mais).',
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
            {done ? (
              <img src="/brand/a-symbol.svg" alt="" aria-hidden="true" className="size-20" />
            ) : (
              <span className="gradiente-botao inline-flex size-16 items-center justify-center rounded-full text-white shadow-raised">
                <current.icon className="size-8" aria-hidden="true" />
              </span>
            )}
            <h3 className="text-xl font-semibold">{done ? 'Seu jardim está pronto para florescer' : current.title}</h3>
            <p className="max-w-sm text-ink-2">
              {done
                ? 'Comece pelas carteiras: informe o saldo de hoje e configure o salário. Você pode rever este tutorial quando quiser, pelo botão de ajuda.'
                : current.text}
            </p>
            {!done && (
              <p className="max-w-sm rounded-botao bg-section px-4 py-3 text-left text-sm">
                <span className="font-semibold">Como usar: </span>
                {current.how}
              </p>
            )}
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
