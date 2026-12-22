import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { HI } from './hi'

// Per-device preferences: each family member picks their own language and
// whether they want the simple screen with big buttons.

export type Lang = 'en' | 'hi'
interface Prefs {
  lang: Lang
  simple: boolean
  setLang: (l: Lang) => void
  setSimple: (on: boolean) => void
}

let current: Lang = (localStorage.getItem('lang') as Lang | null) ?? 'en'

/**
 * Translate an English UI text. `{name}` placeholders are filled from vars.
 * Texts without a Hindi version stay in English.
 */
export function t(en: string, vars?: Record<string, string | number>): string {
  let out = current === 'hi' ? (HI[en] ?? en) : en
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

const Ctx = createContext<Prefs>({ lang: 'en', simple: false, setLang: () => {}, setSimple: () => {} })

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current)
  const [simple, setSimpleState] = useState(localStorage.getItem('simple') === '1')

  const setLang = useCallback((l: Lang) => {
    current = l
    localStorage.setItem('lang', l)
    setLangState(l)
  }, [])
  const setSimple = useCallback((on: boolean) => {
    localStorage.setItem('simple', on ? '1' : '0')
    setSimpleState(on)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'
    document.documentElement.classList.toggle('simple', simple)
  }, [lang, simple])

  // key forces every screen to redraw in the new language.
  return (
    <Ctx.Provider value={{ lang, simple, setLang, setSimple }}>
      <div key={lang} style={{ display: 'contents' }}>
        {children}
      </div>
    </Ctx.Provider>
  )
}

export const usePrefs = () => useContext(Ctx)

/** Locale for dates shown on screen (documents for renters stay in English). */
export const uiLocale = () => (current === 'hi' ? 'hi-IN' : 'en-IN')

/** "2026-12-01" -> "December 2026" / "दिसंबर 2026" */
export const uiMonth = (d: string | null | undefined) =>
  d ? new Date(d.slice(0, 7) + '-01T00:00:00').toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric' }) : ''

/** Counted text: `one` for exactly 1, `many` otherwise. Both take {n}. */
export const tn = (n: number, one: string, many: string, vars?: Record<string, string | number>) => t(n === 1 ? one : many, { n, ...vars })

/** "2026-12-05" -> "5 Dec 2026", in the screen's language. */
export const uiDate = (d: string | null | undefined) =>
  d ? new Date(d.slice(0, 10) + 'T00:00:00').toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : ''
