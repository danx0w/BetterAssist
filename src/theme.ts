import { useEffect, useState } from 'react'

export type ThemeMode = 'light' | 'dark' | 'system'
export const THEME_KEY = 'ba-theme'

const BAR_COLORS = { light: '#ffffff', dark: '#0a1310' }

function storedMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system'
  } catch {
    return 'system'
  }
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

/** Light / Dark / System theme, saved on this device. */
export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(storedMode)
  const [systemDark, setSystemDark] = useState(() => darkQuery().matches)

  useEffect(() => {
    const mq = darkQuery()
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolved: 'light' | 'dark' = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode

  useEffect(() => {
    document.documentElement.dataset.theme = resolved
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLORS[resolved])
    try {
      localStorage.setItem(THEME_KEY, mode)
    } catch {
      // Private mode etc.: the theme still works, it just isn't remembered.
    }
  }, [mode, resolved])

  return { mode, setMode, resolved }
}
