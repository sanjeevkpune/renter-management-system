import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { pageLabel, previousPage } from '../lib/backnav'
import { t, uiMonth } from '../lib/prefs'
import Icon, { type IconName } from './Icon'

/** Page title row with an optional back link, subtitle and actions on the right. */
export function PageHeader({
  title,
  subtitle,
  back,
  children,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  back?: { to: string; label: string } | { onClick: () => void; label: string }
  children?: ReactNode
}) {
  const navigate = useNavigate()
  // Go back to the page the user came from when there is one in this visit;
  // the fixed target is only used when the page was opened directly.
  const prev = previousPage()
  if (back && 'to' in back && prev) back = { onClick: () => navigate(-1), label: pageLabel(prev) }
  return (
    <header className="page-header">
      {back &&
        ('to' in back ? (
          <Link className="back-link" to={back.to}>
            <Icon name="back" size={18} /> {back.label}
          </Link>
        ) : (
          <button type="button" className="back-link" onClick={back.onClick}>
            <Icon name="back" size={18} /> {back.label}
          </button>
        ))}
      {(title || children) && (
        <div className="page-header-row">
          <div className="page-header-text">
            {title && <h1>{title}</h1>}
            {subtitle && <p className="subtitle">{subtitle}</p>}
          </div>
          {children && <div className="page-header-actions">{children}</div>}
        </div>
      )}
    </header>
  )
}

type Tone = 'brand' | 'green' | 'amber' | 'red' | 'blue' | 'violet'

export function StatCard({
  label,
  value,
  icon,
  tone = 'brand',
  hint,
}: {
  label: string
  value: ReactNode
  icon: IconName
  tone?: Tone
  hint?: ReactNode
}) {
  return (
    <div className={`stat-card tone-${tone}`}>
      <span className="stat-label">
        <Icon name={icon} size={16} /> {label}
      </span>
      <strong className="stat-value">{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  )
}

const AVATAR_TONES = ['#0b5f6e', '#6a4585', '#8c3b5e', '#855000', '#17683a', '#1d5a8a', '#9c3b26', '#4a5a1c']

/** Round initials badge, coloured from the name so each person keeps their colour. */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const color = AVATAR_TONES[hash % AVATAR_TONES.length]
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: color }} aria-hidden="true">
      {initials || '?'}
    </span>
  )
}

export function Progress({ value, tone = 'brand' }: { value: number; tone?: Tone }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div className={`progress tone-${tone}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%` }} />
    </div>
  )
}

/** Says what belongs here, why it is empty and, with `action`, how to start. */
export function EmptyState({ icon, title, action, children }: { icon: IconName; title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={26} />
      </span>
      <strong>{title}</strong>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  )
}

export function Section({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-list" role="status" aria-label={t('Loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  )
}

/** "‹ December 2026 ›" month switcher; the label opens the native month picker. */
export function MonthSwitcher({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const shift = (d: number) => {
    const [y, m] = month.split('-').map(Number)
    const to = new Date(y!, m! - 1 + d, 1)
    onChange(`${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, '0')}`)
  }
  return (
    <div className="month-switcher">
      <button type="button" className="icon-btn" aria-label={t('Previous month')} onClick={() => shift(-1)}>
        <Icon name="back" size={18} />
      </button>
      <label className="month-label">
        <Icon name="calendar" size={16} />
        <span>{uiMonth(month)}</span>
        <input type="month" value={month} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={t('Pick a month')} />
      </label>
      <button type="button" className="icon-btn" aria-label={t('Next month')} onClick={() => shift(1)}>
        <Icon name="chevron" size={18} />
      </button>
    </div>
  )
}

/** Tiny dependency-free area chart for a short series (e.g. six months of rent). */
export function Sparkline({ values, labels, format }: { values: number[]; labels: string[]; format: (v: number) => string }) {
  const w = 320
  const h = 120
  const max = Math.max(1, ...values)
  const min = Math.min(...values)
  // Start the scale a little below the lowest month so month-to-month changes are visible.
  const base = Math.max(0, min - (max - min) * 0.8 - max * 0.02)
  const step = values.length > 1 ? (w - 16) / (values.length - 1) : w
  const pts = values.map((v, i) => [8 + i * step, h - 14 - ((v - base) / (max - base || 1)) * (h - 34)] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `${line} L${pts[pts.length - 1]?.[0] ?? w},${h} L${pts[0]?.[0] ?? 0},${h} Z`
  return (
    <div className="spark">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#spark-fill)" />
        <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="spark-dots">
        {pts.map(([x, y], i) => (
          <i key={i} style={{ left: `${(x / w) * 100}%`, top: `${(y / h) * 100}%` }} />
        ))}
      </div>
      <div className="spark-labels">
        {labels.map((l, i) => (
          <span key={l + i} title={format(values[i] ?? 0)}>
            <strong>{format(values[i] ?? 0)}</strong>
            {l}
          </span>
        ))}
      </div>
    </div>
  )
}
