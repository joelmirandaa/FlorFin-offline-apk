import {
  BarChart3,
  CalendarDays,
  CreditCard,
  Eye,
  EyeOff,
  CircleHelp,
  Home,
  Layers,
  Menu,
  Plus,
  ReceiptText,
  Repeat,
  UserRound,
  Wallet,
  X,
} from 'lucide-react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

import { LogoHorizontal } from '../components/Logo'
import { useToast } from '../components/Toast'
import { Alert, Button, IconButton, Skeleton, cx } from '../components/ui'
import { AppLockGate } from '../features/AppLock'
import { OnboardingProvider, useOpenTutorial } from '../features/Onboarding'
import { useTransactionForm } from '../features/TransactionForm'
import { WelcomePage } from '../features/Welcome'
import { closeTopmost, useBackHandler, useGoBack } from '../lib/back'
import { usePrefs } from '../lib/prefs'
import { useMe } from '../lib/queries'

const NAV = [
  { to: '/', label: 'Início', icon: Home, end: true },
  { to: '/lancamentos', label: 'Lançamentos', icon: ReceiptText },
  { to: '/contas', label: 'Carteiras', icon: Wallet },
  { to: '/cartoes', label: 'Cartões', icon: CreditCard },
  { to: '/parcelamentos', label: 'Parcelamentos', icon: Layers },
  { to: '/assinaturas', label: 'Assinaturas', icon: Repeat },
  { to: '/calendario', label: 'Calendário', icon: CalendarDays },
  { to: '/relatorios', label: 'Relatórios', icon: BarChart3 },
]

/** Itens do menu "Mais" no celular: o que não cabe na barra inferior. */
const MORE_NAV = [
  { to: '/contas', label: 'Carteiras', icon: Wallet },
  { to: '/cartoes', label: 'Cartões', icon: CreditCard },
  { to: '/assinaturas', label: 'Assinaturas', icon: Repeat },
  { to: '/relatorios', label: 'Relatórios', icon: BarChart3 },
  { to: '/perfil', label: 'Perfil e configurações', icon: UserRound },
]

export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-40 w-full rounded-cartao" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28 rounded-cartao" />
        <Skeleton className="h-28 rounded-cartao" />
        <Skeleton className="h-28 rounded-cartao" />
      </div>
    </div>
  )
}

function HideValuesButton() {
  const { hideValues, toggleHideValues } = usePrefs()
  return (
    <IconButton label={hideValues ? 'Mostrar valores' : 'Ocultar valores'} onClick={toggleHideValues}>
      {hideValues ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
    </IconButton>
  )
}

function HelpButton() {
  const openTutorial = useOpenTutorial()
  return (
    <IconButton label="Ajuda: ver o tutorial" onClick={openTutorial}>
      <CircleHelp className="size-5" />
    </IconButton>
  )
}

export function AppLayout() {
  return (
    <>
      <AndroidBackButton />
      <AppLockGate>
        <AppContent />
      </AppLockGate>
    </>
  )
}

/** Tempo para apertar voltar de novo e sair, na tela inicial. */
const EXIT_WINDOW_MS = 2000

/**
 * Voltar do Android (botão ou gesto). Sem isto, o sistema fecha o app em qualquer tela.
 * Fecha primeiro o que estiver aberto (modal, formulário, menu); senão, volta para a tela anterior; na tela inicial,
 * pede para apertar de novo para sair.
 */
function AndroidBackButton() {
  const location = useLocation()
  const goBack = useGoBack()
  const toast = useToast()
  const latest = useRef({ pathname: location.pathname, goBack, toast })
  useLayoutEffect(() => {
    latest.current = { pathname: location.pathname, goBack, toast }
  })
  const lastPress = useRef(0)

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const listener = App.addListener('backButton', () => {
      if (closeTopmost()) return
      const { pathname, goBack, toast } = latest.current
      if (pathname !== '/') {
        goBack('/')
        return
      }
      const now = Date.now()
      if (now - lastPress.current < EXIT_WINDOW_MS) {
        void App.exitApp()
      } else {
        lastPress.current = now
        toast('Aperte voltar de novo para sair.')
      }
    })
    return () => {
      void listener.then((handle) => handle.remove())
    }
  }, [])

  return null
}

function AppContent() {
  const me = useMe()
  const openForm = useTransactionForm()
  const [moreOpen, setMoreOpen] = useState(false)
  useBackHandler(moreOpen, () => setMoreOpen(false))

  if (me.isPending) {
    return (
      <div className="grid min-h-dvh place-items-center pt-[var(--inset-top)] pb-[var(--inset-bottom)]">
        <Skeleton className="h-12 w-48" />
      </div>
    )
  }
  if (me.isError) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 pt-[var(--inset-top)] pb-[var(--inset-bottom)]">
        <div className="max-w-sm">
          <Alert tone="danger">{me.error.message}</Alert>
        </div>
      </div>
    )
  }
  // Primeiro uso: sem conta nem senha, só o nome.
  if (!me.data.name) {
    return <WelcomePage />
  }

  return (
    <OnboardingProvider>
      <div className="min-h-dvh md:pl-[264px]">
        <a
          href="#conteudo"
          className="sr-only z-50 rounded-botao bg-brand px-4 py-2 text-on-brand focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Pular para o conteúdo
        </a>

        {/* Menu lateral (desktop) */}
        <aside className="fixed inset-y-0 left-0 hidden w-[calc(264px+var(--inset-left))] flex-col border-r border-line bg-surface pt-[var(--inset-top)] pb-[var(--inset-bottom)] pl-[var(--inset-left)] md:flex">
          <div className="flex h-[72px] items-center px-6">
            <NavLink to="/" aria-label="FlorFin, página inicial">
              <LogoHorizontal className="h-9" />
            </NavLink>
          </div>
          <div className="px-4 pb-4">
            <Button full icon={<Plus className="size-5" />} onClick={() => openForm()}>
              Adicionar
            </Button>
          </div>
          <nav aria-label="Principal" className="flex-1 overflow-y-auto px-3">
            <ul className="flex flex-col gap-0.5">
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cx(
                        'flex h-11 items-center gap-3 rounded-botao px-3 font-medium transition',
                        isActive ? 'bg-selected font-semibold text-accent' : 'text-ink hover:bg-hover hover:text-accent',
                      )
                    }
                  >
                    <item.icon className="size-6" aria-hidden="true" />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="border-t border-line p-3">
            <NavLink
              to="/perfil"
              className={({ isActive }) =>
                cx(
                  'flex h-11 items-center gap-3 rounded-botao px-3 font-medium',
                  isActive ? 'bg-selected text-accent' : 'hover:bg-hover',
                )
              }
            >
              <UserRound className="size-6" aria-hidden="true" />
              <span className="truncate">{me.data.name}</span>
            </NavLink>
          </div>
        </aside>

        {/* Cabeçalho */}
        {/* O fundo do cabeçalho se estende por trás da barra de status; o conteúdo fica abaixo dela. */}
        <header className="sticky top-0 z-30 border-b border-line bg-bg/95 pt-[var(--inset-top)] backdrop-blur">
          <div className="flex h-14 items-center justify-between px-4 md:h-16 md:px-8">
          <NavLink to="/" aria-label="FlorFin, página inicial" className="md:hidden">
            <LogoHorizontal className="h-8" />
          </NavLink>
          <span className="hidden md:block" />
          <div className="flex items-center gap-1">
            <HelpButton />
            <HideValuesButton />
            <NavLink
              to="/perfil"
              aria-label="Perfil e configurações"
              title="Perfil e configurações"
              className="hidden size-11 items-center justify-center rounded-botao text-ink-2 hover:bg-hover hover:text-ink md:inline-flex"
            >
              <UserRound className="size-5" />
            </NavLink>
          </div>
          </div>
        </header>

        <main
          id="conteudo"
          className="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-[calc(7rem+var(--inset-bottom))] md:px-8 md:pb-[calc(3rem+var(--inset-bottom))]"
        >
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>

        {/* Barra inferior (celular) */}
        <nav
          aria-label="Atalhos"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pr-[var(--inset-right)] pb-[var(--inset-bottom)] pl-[var(--inset-left)] md:hidden"
        >
          <ul className="grid h-16 grid-cols-5 items-center">
            <BottomLink to="/" label="Início" icon={Home} end />
            <BottomLink to="/parcelamentos" label="Parcelamentos" icon={Layers} />
            <li className="flex justify-center">
              <NavLink
                to="/lancamentos"
                aria-label="Lançamentos"
                title="Lançamentos"
                className={({ isActive }) =>
                  cx(
                    'gradiente-botao -mt-6 inline-flex size-14 items-center justify-center rounded-full text-white shadow-raised',
                    isActive && 'ring-4 ring-brand/30',
                  )
                }
              >
                <Plus className="size-7" aria-hidden="true" />
              </NavLink>
            </li>
            <BottomLink to="/calendario" label="Calendário" icon={CalendarDays} />
            <li>
              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen(true)}
                className="flex w-full flex-col items-center gap-0.5 py-1 text-xs font-medium text-ink-2"
              >
                <Menu className="size-6" aria-hidden="true" />
                Mais
              </button>
            </li>
          </ul>
        </nav>

        {moreOpen && (
          <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Mais opções">
            <button
              type="button"
              aria-label="Fechar"
              className="absolute inset-0 bg-noite/55"
              onClick={() => setMoreOpen(false)}
            />
            <div className="absolute inset-x-0 bottom-0 rounded-t-modal bg-surface p-4 pb-[calc(1rem+var(--inset-bottom))]">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold">Mais</span>
                <IconButton label="Fechar" onClick={() => setMoreOpen(false)}>
                  <X className="size-5" />
                </IconButton>
              </div>
              <ul className="flex flex-col">
                {MORE_NAV.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={() => setMoreOpen(false)}
                      className="flex h-12 items-center gap-3 rounded-botao px-3 font-medium hover:bg-hover"
                    >
                      <item.icon className="size-6 text-ink-2" aria-hidden="true" />
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </OnboardingProvider>
  )
}

function BottomLink({
  to,
  label,
  icon: Icon,
  end,
}: {
  to: string
  label: string
  icon: typeof Home
  end?: boolean
}) {
  return (
    <li>
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
          cx(
            'flex flex-col items-center gap-0.5 py-1 text-xs font-medium',
            isActive ? 'font-semibold text-accent' : 'text-ink-2',
          )
        }
      >
        <Icon className="size-6" aria-hidden="true" />
        {label}
      </NavLink>
    </li>
  )
}
