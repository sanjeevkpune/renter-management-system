import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Facade, { FacadeKey, type FlatWindow } from '../components/Facade'
import Icon from '../components/Icon'
import { Avatar, EmptyState, Progress, Section, Skeleton, Sparkline, StatCard } from '../components/ui'
import { useAuth } from '../lib/auth'
import { billToPay, isLate, owes, totalDue, withEarlierDues } from '../lib/dues'
import { BILL_STATUS_LABEL, inr, inrShort, today } from '../lib/format'
import { supabase, type FlatOverview, type SheetRow } from '../lib/supabase'
import { t, tn, uiLocale, uiMonth, usePrefs } from '../lib/prefs'
import SimpleHome from './SimpleHome'

/** Overview of the current month: collection, occupancy and who still has to pay. */
export default function Home() {
  const { simple } = usePrefs()
  return simple ? <SimpleHome /> : <Dashboard />
}

function Dashboard() {
  const { profile } = useAuth()
  const month = today().slice(0, 7)
  const [rows, setRows] = useState<SheetRow[] | null>(null)
  const [flats, setFlats] = useState<FlatOverview[]>([])
  const [error, setError] = useState<string | null>(null)
  const [trend, setTrend] = useState<{ entry_date: string; amount: number }[]>([])

  useEffect(() => {
    Promise.all([supabase.rpc('month_sheet', { p_month: `${month}-01` }), supabase.from('flat_overview').select('*')]).then(async ([s, f]) => {
      let sheet = (s.data as SheetRow[]) ?? []
      let problem = s.error?.message ?? f.error?.message ?? null
      try {
        sheet = await withEarlierDues(sheet, month)
      } catch (e) {
        problem ??= (e as Error).message
      }
      setRows(sheet)
      setFlats((f.data as FlatOverview[]) ?? [])
      setError(problem)
    })
  }, [month])

  // Rent & electricity collected in each of the last six months.
  const months6 = Array.from({ length: 6 }, (_, i) => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(y!, m! - 6 + i, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
  const from6 = months6[0]
  useEffect(() => {
    supabase
      .from('ledger')
      .select('entry_date, amount')
      .eq('category', 'rent_electricity')
      .gte('entry_date', `${from6}-01`)
      .then(({ data }) => setTrend((data as { entry_date: string; amount: number }[]) ?? []))
  }, [from6])
  const series = months6.map((m) => trend.filter((t) => t.entry_date.startsWith(m)).reduce((s, t) => s + Number(t.amount), 0))
  // Compare this month so far with the same days of last month (1st to today's
  // date), so mid-month does not look like a big drop.
  const dayNow = Number(today().slice(8, 10))
  const last = series[series.length - 1] ?? 0
  const prev = trend
    .filter((t) => t.entry_date.startsWith(months6[4]!) && Number(t.entry_date.slice(8, 10)) <= dayNow)
    .reduce((s, t) => s + Number(t.amount), 0)
  const change = prev ? ((last - prev) / prev) * 100 : 0

  const sheet = rows ?? []
  const billed = sheet.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const collected = sheet.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
  // What is still owed this month (an overpayment carried from last month lowers it).
  const pending = sheet.reduce((s, r) => s + Math.max(Number(r.balance ?? 0), 0), 0)
  const unpaid = sheet.filter(owes).sort((a, b) => Number(isLate(b)) - Number(isLate(a)))
  const overdue = unpaid.filter(isLate)
  const earlier = sheet.reduce((s, r) => s + Number(r.earlier_due ?? 0), 0)
  const missing = sheet.filter((r) => !r.bill_id)
  const lettable = flats.filter((f) => f.status === 'let' || f.status === 'vacant')
  const let_ = flats.filter((f) => f.status === 'let').length
  // A renter whose move-in date is still ahead is not living there yet.
  const movingIn = flats.filter((f) => f.status === 'let' && f.start_date && f.start_date > today()).length
  const vacant = flats.filter((f) => f.status === 'vacant')
  const occupancy = lettable.length ? (let_ / lettable.length) * 100 : 0
  // The month as a street: each building with one window per flat.
  const street = [...new Map(flats.map((f) => [f.building_id, f.building_name])).entries()]
    .map(([id, name]) => ({ id, name, flats: flats.filter((f) => f.building_id === id && f.status !== 'inactive').map((f) => windowOf(f, sheet)) }))
    .filter((b) => b.flats.some((w) => w.state !== 'other'))
  const firstName = (profile?.full_name || '').split(' ')[0]
  const hour = new Date().getHours()
  const greet = t(hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening')

  return (
    <div className="stack-lg">
      <section className="hero month">
        <div className="month-text">
          <p className="eyebrow">
            {greet}
            {firstName ? `, ${firstName}` : ''}
          </p>
          <h1>{uiMonth(month)}</h1>
          <div className="big num" style={{ marginTop: 16 }}>
            {inr(Math.round(collected))}
          </div>
          <p className="month-say">
            {billed
              ? t('collected of {total}', { total: inr(Math.round(billed)) })
              : t('Collected this month')}
            {pending > 0.5 && (
              <>
                . <strong className="num">{t('{x} still to come.', { x: inr(Math.round(pending)) })}</strong>
              </>
            )}
            {earlier >= 0.5 && <> {t('{x} is also due from earlier months.', { x: inr(Math.round(earlier)) })}</>}
          </p>
          <div style={{ marginTop: 16 }}>
            <Link to="/bills" className="button on-night">
              <Icon name="receipt" size={18} /> {t('Open bills')}
            </Link>
          </div>
          {street.length > 0 && <FacadeKey states={new Set(street.flatMap((b) => b.flats.map((f) => f.state)))} />}
        </div>
        {street.length > 0 && (
          <div className="street">
            {street.map((b) => (
              <Facade key={b.id} name={b.name} flats={b.flats} />
            ))}
          </div>
        )}
      </section>

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="stats four">
        <StatCard icon="building" tone="brand" label={t('Flats let')} value={t('{a} of {b}', { a: let_, b: lettable.length })} hint={`${Math.round(occupancy)}%`} />
        <StatCard
          icon="users"
          tone="violet"
          label={t('Renters')}
          value={let_ - movingIn}
          hint={movingIn ? t('living now, {n} moving in soon', { n: movingIn }) : t('living with you now')}
        />
        <StatCard icon="alert" tone={overdue.length ? 'red' : 'green'} label={t('Overdue')} value={overdue.length} hint={overdue.length ? inr(Math.round(overdue.reduce((s, r) => s + (r.status === 'overdue' ? totalDue(r) : Number(r.earlier_due ?? 0)), 0))) : t('all on time')} />
        <StatCard icon="doorIn" tone="amber" label={t('Vacant flats')} value={vacant.length} hint={t(vacant.length ? 'ready to let' : 'fully let')} />
      </div>

      <div className="quick">
        <Link to="/bills?readings=1">
          <span className="stat-icon tone-brand">
            <Icon name="zap" />
          </span>
          {t('Meter readings')}
        </Link>
        <Link to="/bills?unpaid=1">
          <span className="stat-icon tone-green">
            <Icon name="send" />
          </span>
          {t('Send reminders')}
        </Link>
        <Link to="/expenses">
          <span className="stat-icon tone-amber">
            <Icon name="wallet" />
          </span>
          {t('Add expense')}
        </Link>
        <Link to="/reports">
          <span className="stat-icon tone-violet">
            <Icon name="chart" />
          </span>
          {t('Reports')}
        </Link>
      </div>

      <div className="home-cols">
        <Section title={t('Still to collect')} action={<Link to="/bills?unpaid=1">{t('See all')}</Link>}>
          {rows == null ? (
            <Skeleton rows={3} />
          ) : error ? (
            <p className="muted">{t('The list will show here once the app can reach the internet.')}</p>
          ) : sheet.length === 0 ? (
            <EmptyState
              icon="users"
              title={t('No renters this month')}
              action={
                <Link className="button" to="/buildings">
                  {t(flats.length ? 'Open buildings' : 'Add a building')}
                </Link>
              }
            >
              {t(flats.length ? 'Move a renter into a flat to start billing.' : 'Add a building and its flats, then move your renters in.')}
            </EmptyState>
          ) : unpaid.length === 0 ? (
            <EmptyState
              icon="check"
              title={t(missing.length ? 'No unpaid bills yet' : 'Everyone has paid')}
              action={
                missing.length > 0 && (
                  <Link className="button" to="/bills?readings=1">
                    <Icon name="zap" size={18} /> {t('Enter meter readings')}
                  </Link>
                )
              }
            >
              {missing.length
                ? tn(missing.length, '1 flat still needs this month’s meter reading.', '{n} flats still need this month’s meter reading.')
                : t('Nothing pending for this month.')}
            </EmptyState>
          ) : (
            <div className="card list-card">
              {unpaid.slice(0, 6).map((r) => (
                <Link key={r.tenancy_id} className="list-row" to={`/payments/new?tenancy=${r.tenancy_id}&bill=${billToPay(r)}`}>
                  <Avatar name={r.renter_name} />
                  <div className="grow">
                    <div className="title ellipsis">{r.renter_name}</div>
                    <div className="sub">
                      {t('Flat')} {r.flat_label}, {r.building_name}
                      {r.earlier_due ? <div>{t('{x} from earlier months', { x: inr(r.earlier_due) })}</div> : null}
                    </div>
                  </div>
                  <div className="end">
                    <strong className="num">{inr(totalDue(r))}</strong>
                    <Status row={r} />
                  </div>
                </Link>
              ))}
            </div>
          )}
          {missing.length > 0 && unpaid.length > 0 && (
            <Link to="/bills?readings=1" className="hint" style={{ textDecoration: 'none' }}>
              <Icon name="zap" size={18} /> {tn(missing.length, '1 flat still needs this month’s meter reading. Tap to enter.', '{n} flats still need this month’s meter reading. Tap to enter.')}
            </Link>
          )}
        </Section>

        <Section title={t('Your buildings')} action={<Link to="/buildings">{t('Manage')}</Link>}>
          <div className="stack">
            {[...new Map(flats.map((f) => [f.building_id, f.building_name])).entries()]
              // Sold or unused buildings (no flats to let, no bills this month) stay off Home.
              .filter(([id]) => flats.some((f) => f.building_id === id && (f.status === 'let' || f.status === 'vacant')) || sheet.some((r) => r.building_id === id))
              .map(([id, name]) => {
              const own = flats.filter((f) => f.building_id === id)
              const l = own.filter((f) => f.status === 'let').length
              const total = own.filter((f) => f.status === 'let' || f.status === 'vacant').length
              const b = sheet.filter((r) => r.building_id === id)
              const billedB = b.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
              const paidB = b.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
              return (
                <Link key={id} to={`/buildings/${id}`} className="card link-card stack">
                  <div className="row">
                    <span className="stat-icon tone-brand">
                      <Icon name="building" size={18} />
                    </span>
                    <div className="grow">
                      <strong>{name}</strong>
                      <div className="muted small">
                        {t('{a}/{b} flats let', { a: l, b: total })}
                      </div>
                    </div>
                    <div className="end" style={{ textAlign: 'right' }}>
                      <strong className="num">{inr(paidB)}</strong>
                      <div className="muted small">{t('of {x}', { x: inr(billedB) })}</div>
                    </div>
                  </div>
                  <Progress value={billedB ? (paidB / billedB) * 100 : 0} tone="green" />
                </Link>
              )
            })}
            {rows == null && <Skeleton rows={2} />}
          </div>
        </Section>
      </div>

      <div className="card stack">
        <div className="row-between wrap">
          <div>
            <h2>{t('Rent collected, last 6 months')}</h2>
            <p className="muted small">{t('Rent and electricity received each month')}</p>
          </div>
          {prev > 0 && (
            <span className={`delta ${change >= 0 ? 'up' : 'down'}`}>
              <Icon name={change >= 0 ? 'trendUp' : 'trendDown'} size={14} />
              {t('{n}% vs same days last month', { n: Math.abs(Math.round(change)) })}
            </span>
          )}
        </div>
        <Sparkline
          values={series}
          labels={months6.map((m) => new Date(m + '-01T00:00:00').toLocaleDateString(uiLocale(), { month: 'short' }))}
          format={inrShort}
        />
      </div>
    </div>
  )
}

/** Overdue when an earlier month is unpaid, whatever this month's own bill says. */
function Status({ row }: { row: SheetRow }) {
  const status = isLate(row) ? 'overdue' : row.status
  return status && <span className={`badge status-${status}`}>{t(BILL_STATUS_LABEL[status])}</span>
}

/** The state of one flat's window this month, and where tapping it goes. */
function windowOf(f: FlatOverview, sheet: SheetRow[]): FlatWindow {
  const r = sheet.find((x) => x.flat_id === f.id)
  const base = { id: f.id, label: f.label }
  const say = (what: string, who?: string | null) => [`${t('Flat')} ${f.label}`, who, what].filter(Boolean).join(', ')
  if (r && isLate(r)) {
    return {
      ...base,
      state: 'overdue',
      title: say(`${t(BILL_STATUS_LABEL.overdue)} ${inr(totalDue(r))}`, r.renter_name),
      to: `/payments/new?tenancy=${r.tenancy_id}&bill=${billToPay(r)}`,
    }
  }
  if (r?.bill_id && r.status) {
    const state = r.status === 'partly_paid' ? 'part' : r.status
    const owes = state === 'paid' ? '' : ` ${inr(r.balance)}`
    return {
      ...base,
      state,
      title: say(t(BILL_STATUS_LABEL[r.status]) + owes, r.renter_name),
      to: state === 'paid' ? `/renters/${r.renter_id}` : `/payments/new?tenancy=${r.tenancy_id}&bill=${r.bill_id}`,
    }
  }
  if (r) return { ...base, state: 'nobill', title: say(t('No bill yet'), r.renter_name), to: '/bills?readings=1' }
  if (f.status === 'vacant') return { ...base, state: 'vacant', title: say(t('Vacant')), to: `/flats/${f.id}/move-in` }
  // Let, but not billed this month: a renter who moves in later.
  if (f.tenancy_id) return { ...base, state: 'nobill', title: say(t('No bill yet'), f.renter_name), to: `/renters/${f.renter_id}` }
  return { ...base, state: 'other', title: say(t('Owner occupied')) }
}
