import { useEffect, useState } from 'react'
import { friendlyError } from '../lib/errors'
import Icon from './Icon'

interface Toast {
  id: number
  text: string
  kind: 'ok' | 'error'
}

const EVENT = 'app-toast'
let next = 1

/** Show a short message at the bottom of the screen, e.g. toast('Saved'). */
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  window.dispatchEvent(new CustomEvent<Toast>(EVENT, { detail: { id: next++, text, kind } }))
}

export default function Toaster() {
  const [items, setItems] = useState<Toast[]>([])
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<Toast>).detail
      setItems((xs) => [...xs, t])
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.kind === 'error' ? 7000 : 3500)
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>
          <Icon name={t.kind === 'error' ? 'alert' : 'check'} size={18} />
          {t.kind === 'error' ? friendlyError(t.text) : t.text}
        </div>
      ))}
    </div>
  )
}
