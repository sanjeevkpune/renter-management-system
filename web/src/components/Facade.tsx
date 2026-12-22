import { Link } from 'react-router-dom'
import { t } from '../lib/prefs'

/**
 * What a flat's window shows. The shape changes as well as the colour, so the
 * picture still reads without colour: lit, half lit, outlined, shuttered.
 */
export type WindowState = 'paid' | 'part' | 'due' | 'overdue' | 'nobill' | 'let' | 'vacant' | 'other'

export interface FlatWindow {
  id: string
  label: string
  state: WindowState
  /** Read out by screen readers and shown on hover. */
  title?: string
  to?: string
}

/** Groups flats into floors, top floor first: by number (101, 102 / 201...) when possible. */
function floors(flats: FlatWindow[]): FlatWindow[][] {
  const sorted = [...flats].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }))
  const numbered = sorted.length > 0 && sorted.every((f) => /^\d{3,4}\D?$/.test(f.label))
  const rows: FlatWindow[][] = []
  if (numbered) {
    const byFloor = new Map<string, FlatWindow[]>()
    for (const f of sorted) {
      const floor = f.label.replace(/\D/g, '').slice(0, -2)
      byFloor.set(floor, [...(byFloor.get(floor) ?? []), f])
    }
    for (const row of byFloor.values()) for (let i = 0; i < row.length; i += 4) rows.push(row.slice(i, i + 4))
  } else {
    const cols = Math.min(4, Math.ceil(Math.sqrt(sorted.length)))
    for (let i = 0; i < sorted.length; i += cols) rows.push(sorted.slice(i, i + cols))
  }
  return rows.reverse()
}

/** A building drawn from its own flats, one window each. */
export default function Facade({ name, flats, small = false }: { name?: string; flats: FlatWindow[]; small?: boolean }) {
  return (
    <div className={small ? 'facade small' : 'facade'} aria-hidden={small || undefined}>
      <span className="facade-tank" />
      <div className="facade-wall">
        {floors(flats).map((row) => (
          <div className="facade-floor" key={row[0]!.id}>
            {row.map((f) => {
              const inner = (
                <>
                  <span className={`glass-pane is-${f.state}`} />
                  {!small && <span className="win-label">{f.label}</span>}
                </>
              )
              return f.to && !small ? (
                <Link key={f.id} to={f.to} className="win" title={f.title} aria-label={f.title ?? f.label}>
                  {inner}
                </Link>
              ) : (
                <span key={f.id} className="win" title={small ? undefined : f.title}>
                  {inner}
                </span>
              )
            })}
          </div>
        ))}
        <span className="facade-door" />
      </div>
      {name && <span className="facade-name">{name}</span>}
    </div>
  )
}

const KEY: [WindowState, string][] = [
  ['paid', 'Paid'],
  ['part', 'Part paid'],
  ['due', 'Due'],
  ['overdue', 'Overdue'],
  ['nobill', 'No bill yet'],
  ['vacant', 'Vacant'],
]

/** What the windows mean; only the kinds that are on screen. */
export function FacadeKey({ states }: { states: Set<WindowState> }) {
  return (
    <ul className="facade-key">
      {KEY.filter(([s]) => states.has(s)).map(([s, label]) => (
        <li key={s}>
          <span className={`glass-pane is-${s}`} />
          {t(label)}
        </li>
      ))}
    </ul>
  )
}
