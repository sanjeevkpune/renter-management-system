import { useLocation, useNavigationType } from 'react-router-dom'
import { t } from './prefs'

// Remembers the pages visited inside the app, so a page's back button can
// return to wherever the user actually came from (e.g. a renter's page)
// instead of a fixed parent page.

const stack: { key: string; path: string }[] = []
let lastKey = ''

/**
 * Called while the app shell renders, before the page itself, so the page's
 * back button already knows where the user came from.
 */
export function useTrackHistory() {
  const location = useLocation()
  const type = useNavigationType()
  const path = location.pathname + location.search
  // Pages opened by typing the address all share the key "default", so the path is part of the check.
  if (location.key + path === lastKey) return
  lastKey = location.key + path
  const entry = { key: location.key, path }
  if (type === 'POP') {
    const i = location.key === 'default' ? -1 : stack.findIndex((e) => e.key === location.key)
    if (i >= 0) stack.length = i + 1
    else stack.splice(0, stack.length, entry)
  } else if (type === 'REPLACE' && stack.length) stack[stack.length - 1] = entry
  else stack.push(entry)
}

/** The in-app page before this one, if any. */
export function previousPage(): string | null {
  return stack.length > 1 ? stack[stack.length - 2]!.path : null
}

/** A short name for a page, shown on the back button. */
export function pageLabel(path: string): string {
  const p = path.split('?')[0]!
  if (p === '/') return t('Home')
  if (p === '/bills') return t('Bills')
  if (p.startsWith('/renters/')) return t('Renter')
  if (p === '/renters') return t('Renters')
  if (p.startsWith('/buildings/')) return t('Building')
  if (p === '/buildings') return t('Buildings')
  if (p.startsWith('/receipts/')) return t('Receipt')
  if (p === '/expenses') return t('Expenses')
  if (p === '/reports') return t('Reports')
  if (p === '/admins') return t('Admins')
  if (p === '/settings' || p === '/more') return t('More')
  if (p.startsWith('/payments/')) return t('Record payment')
  return t('Back')
}
