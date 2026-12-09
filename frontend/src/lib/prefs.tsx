import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Theme = 'auto' | 'claro' | 'escuro'

interface Prefs {
  hideValues: boolean
  toggleHideValues: () => void
  setHideValuesDefault: (value: boolean) => void
  hideValuesDefault: boolean
  theme: Theme
  setTheme: (theme: Theme) => void
}

const PrefsContext = createContext<Prefs | null>(null)

function applyTheme(theme: Theme) {
  const dark =
    theme === 'escuro' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#120C09' : '#FBF5EE')
  // No Android, ícones da barra de status claros no tema escuro e escuros no claro (segue o tema do app, não o do celular).
  if (Capacitor.isNativePlatform()) {
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined)
  }
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [hideValuesDefault, setHideDefaultState] = useState(
    () => localStorage.getItem('florfin:ocultar-valores') === 'sim',
  )
  const [hideValues, setHideValues] = useState(hideValuesDefault)
  const [theme, setThemeState] = useState<Theme>(
    () => (localStorage.getItem('florfin:tema') as Theme | null) ?? 'auto',
  )

  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'auto') {
      return
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = () => applyTheme('auto')
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [theme])

  const setTheme = useCallback((value: Theme) => {
    localStorage.setItem('florfin:tema', value)
    setThemeState(value)
  }, [])

  const setHideValuesDefault = useCallback((value: boolean) => {
    localStorage.setItem('florfin:ocultar-valores', value ? 'sim' : 'nao')
    setHideDefaultState(value)
    setHideValues(value)
  }, [])

  const value = useMemo(
    () => ({
      hideValues,
      toggleHideValues: () => setHideValues((current) => !current),
      hideValuesDefault,
      setHideValuesDefault,
      theme,
      setTheme,
    }),
    [hideValues, hideValuesDefault, setHideValuesDefault, theme, setTheme],
  )

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>
}

export function usePrefs(): Prefs {
  const prefs = useContext(PrefsContext)
  if (!prefs) {
    throw new Error('usePrefs precisa estar dentro de PrefsProvider')
  }
  return prefs
}
