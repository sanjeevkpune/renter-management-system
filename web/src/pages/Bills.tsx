import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { Avatar, EmptyState, MonthSwitcher, PageHeader, Progress, Skeleton, StatCard } from '../components/ui'
import { toast } from '../components/Toaster'
import { sendBill, sendReminder } from '../lib/bill'
import { isLate, owes, totalDue, withEarlierDues } from '../lib/dues'
import { BILL_STATUS_LABEL, daysInMonth, daysInclusive, inr, monthEnd, num, today } from '../lib/format'
import { loadSettings, supabase, type Settings, type SheetRow } from '../lib/supabase'
import { openPhoto, removePhoto, uploadPhoto } from '../lib/photos'
import { t, tn, uiDate, uiLocale, uiMonth } from '../lib/prefs'

interface BillMessage {
  bill_id: string
  kind: 'bill' | 'reminder'
  channel: string
  auto: boolean
  status: string
  sent_at: string
}

export default function Bills() {
  const [params, setParams] = useSearchParams()
  const month = params.get('month') ?? today().slice(0, 7)
  const building = params.get('building') ?? ''
  const [sheet, setSheet] = useState<{ month: string; rows: SheetRow[] }>({ month: '', rows: [] })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [settings, setSettings] = useState<Settings>({})
  const [messages, setMessages] = useState<BillMessage[]>([])
  const [emails, setEmails] = useState<Record<string, string | null>>({})
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const [starts, setStarts] = useState<Record<string, string>>({})
  const unpaidOnly = params.get('unpaid') === '1'
  const readingsOnly = params.get('readings') === '1'

  // Never show one month's bills (or what was typed in them) under another month.
  const rows = useMemo(() => (sheet.month === month ? sheet.rows : []), [sheet, month])
  const loading = busy || sheet.month !== month
  const request = useRef(0)

  const load = useCallback(async () => {
    const mine = ++request.current
    // A slower answer for a month the user has already left is dropped.
    const stale = () => mine !== request.current
    setBusy(true)
    const { data, error } = await supabase.rpc('month_sheet', { p_month: `${month}-01` })
    let sheet = (data as SheetRow[]) ?? []
    let problem = error?.message ?? null
    try {
      sheet = await withEarlierDues(sheet, month)
    } catch (e) {
      problem ??= (e as Error).message
    }
    if (stale()) return
    // Move-in dates first, so a first-month bill can suggest part-month rent.
    if (sheet.length) {
      const st = await supabase.from('tenancies').select('id, start_date').in('id', sheet.map((r) => r.tenancy_id))
      if (stale()) return
      setStarts(Object.fromEntries(((st.data ?? []) as { id: string; start_date: string }[]).map((x) => [x.id, x.start_date])))
    }
    setSheet({ month, rows: sheet })
    setError(problem)
    const ids = sheet.flatMap((r) => [r.bill_id, r.earlier_bill_id]).filter(Boolean) as string[]
    if (ids.length) {
      const ph = await supabase.from('bills').select('id, meter_photo_path').in('id', ids)
      if (stale()) return
      setPhotos(Object.fromEntries(((ph.data ?? []) as { id: string; meter_photo_path: string | null }[]).map((x) => [x.id, x.meter_photo_path])))
      const m = await supabase
        .from('renter_messages')
        .select('bill_id, kind, channel, auto, status, sent_at, created_at')
        .in('bill_id', ids)
        .in('kind', ['bill', 'reminder'])
        .in('status', ['sent', 'queued', 'sending'])
        .order('created_at', { ascending: false })
      if (stale()) return
      setMessages(((m.data ?? []) as (BillMessage & { created_at: string })[]).map((x) => ({ ...x, sent_at: x.sent_at ?? x.created_at })))
    } else setMessages([])
    const renterIds = [...new Set(sheet.map((r) => r.renter_id))]
    if (renterIds.length) {
      const e = await supabase.from('renters').select('id, email').in('id', renterIds)
      if (stale()) return
      setEmails(Object.fromEntries(((e.data ?? []) as { id: string; email: string | null }[]).map((x) => [x.id, x.email])))
    }
    setBusy(false)
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    loadSettings().then(setSettings)
  }, [])

  const buildings = useMemo(() => [...new Map(rows.map((r) => [r.building_id, r.building_name])).entries()], [rows])
  const inBuilding = rows.filter((r) => !building || r.building_id === building)
  const unpaid = inBuilding.filter(owes)
  const overdue = unpaid.filter(isLate)
  const needReading = inBuilding.filter((r) => !r.bill_id)
  const shown = readingsOnly ? needReading : unpaidOnly ? unpaid : inBuilding
  const billed = inBuilding.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const collected = inBuilding.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
  const missing = inBuilding.filter((r) => !r.bill_id).length
  const earlier = inBuilding.reduce((s, r) => s + Number(r.earlier_due ?? 0), 0)
  const pending = inBuilding.reduce((s, r) => s + Math.max(Number(r.balance ?? 0), 0), 0)

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  return (
    <div>
      <PageHeader title={t('Bills')} subtitle={t('Rent and electricity for {m}', { m: uiMonth(month) })}>
        <MonthSwitcher month={month} onChange={(m) => set('month', m)} />
      </PageHeader>
      <div className="stats">
        <StatCard icon="receipt" tone="brand" label={t('Billed')} value={inr(Math.round(billed))} />
        <StatCard icon="check" tone="green" label={t('Collected')} value={inr(Math.round(collected))} />
        <StatCard icon="clock" tone="amber" label={t('Pending')} value={inr(Math.round(pending))} hint={earlier >= 0.5 ? t('+ {x} from earlier months', { x: inr(Math.round(earlier)) }) : undefined} />
      </div>
      <div style={{ marginTop: 12 }}>
        <Progress value={billed ? (collected / billed) * 100 : 0} tone="green" />
      </div>
      <div className="filter-bar">
        {buildings.length > 1 && (
          <div className="tabs">
            <button aria-pressed={!building} className={!building ? 'tab active' : 'tab'} onClick={() => set('building', '')}>
              {t('All')}
            </button>
            {buildings.map(([id, name]) => (
              <button key={id} aria-pressed={building === id} className={building === id ? 'tab active' : 'tab'} onClick={() => set('building', id)}>
                {name}
              </button>
            ))}
          </div>
        )}
        <label className={unpaidOnly ? 'toggle on' : 'toggle'}>
          <input type="checkbox" checked={unpaidOnly} onChange={(e) => set('unpaid', e.target.checked ? '1' : '')} />
          <Icon name={unpaidOnly ? 'check' : 'alert'} size={16} />
          {t('Unpaid only')} ({unpaid.length}
          {overdue.length ? `, ${overdue.length} ${t('overdue')}` : ''})
        </label>
      </div>
      <div className="stack">
        {!settings.upi_id && !settings.upi_qr_path && (
          <p className="hint">
            <Icon name="sparkle" size={18} />
            <span>
              {t('Let renters pay by UPI straight from the bill.')} <Link to="/settings">{t('Add your UPI ID in Settings')}</Link>
            </span>
          </p>
        )}
        {unpaid.length > 0 && !readingsOnly && (
          <ReminderRun settings={settings} unpaid={unpaid} emails={emails} messages={messages} onSent={load} />
        )}
        {readingsOnly ? (
          <p className="hint amber row wrap">
            <Icon name="zap" size={18} />
            <span className="grow">
              {missing
                ? tn(missing, 'Showing the one flat that still needs this month’s meter reading.', 'Showing the {n} flats that still need this month’s meter reading.')
                : t('All meter readings for this month are in.')}
            </span>
            <button className="link sm" onClick={() => set('readings', '')}>
              {t('Show all bills')}
            </button>
          </p>
        ) : (
          missing > 0 && (
            <button className="hint amber" style={{ textAlign: 'left', width: '100%' }} onClick={() => set('readings', '1')}>
              <Icon name="zap" size={18} />
              <span>{tn(missing, '1 flat has no bill yet. Enter its meter reading.', '{n} flats have no bill yet. Enter their meter readings.')}</span>
            </button>
          )
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && rows.length === 0 && <Skeleton rows={4} />}
        {!loading && !error && !readingsOnly && shown.length === 0 && (
          <EmptyState icon="receipt" title={t(unpaidOnly ? 'All bills are paid' : 'No renters this month')}>
            {t(unpaidOnly ? 'Nothing is pending for this month.' : 'Move a renter into a flat to start billing.')}
          </EmptyState>
        )}
        <div className="bills-grid">
          {shown.map((r) => (
            <BillCard
              key={`${r.tenancy_id} ${month}`}
              row={r}
              month={month}
              settings={settings}
              messages={messages.filter((m) => m.bill_id === (r.bill_id ?? r.earlier_bill_id))}
              photo={r.bill_id ? (photos[r.bill_id] ?? null) : null}
              startDate={starts[r.tenancy_id] ?? null}
              onSaved={load}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function BillCard({
  row,
  month,
  settings,
  messages,
  photo,
  startDate,
  onSaved,
}: {
  row: SheetRow
  month: string
  settings: Settings
  messages: BillMessage[]
  photo: string | null
  startDate: string | null
  onSaved: () => void
}) {
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [editing, setEditing] = useState(!row.bill_id)
  const [reading, setReading] = useState(row.current_reading?.toString() ?? '')
  // First month: rent only for the days from the move-in date.
  const partFrom = !row.bill_id && startDate && startDate > `${month}-01` && startDate.startsWith(month) ? startDate : null
  const partRent = partFrom
    ? Math.round((Number(row.monthly_rent) * daysInclusive(partFrom, monthEnd(month))) / daysInMonth(month))
    : null
  const [rent, setRent] = useState((row.rent_amount ?? partRent ?? row.monthly_rent).toString())
  const [other, setOther] = useState(row.other_amount ? row.other_amount.toString() : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(fn: () => Promise<void>) {
    setError(null)
    try {
      await fn()
      onSaved()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    }
  }
  const lastBill = messages.find((m) => m.kind === 'bill')
  const lastReminder = messages.find((m) => m.kind === 'reminder')

  const units = reading === '' ? null : Number(reading) - Number(row.previous_reading)
  const lowReading = units != null && units < 0
  const preview =
    Number(rent || 0) + (units != null && units > 0 && row.rate_per_unit != null ? units * Number(row.rate_per_unit) : 0) + Number(other || 0)

  async function removeBill() {
    if (!row.bill_id) return
    if (Number(row.paid_amount ?? 0) > 0) {
      setError('This bill has payments. Delete those payments first (open the receipt from the renter’s page).')
      return
    }
    if (!window.confirm(`Delete the ${uiMonth(month)} bill of ${inr(row.total_amount)} for ${row.renter_name}? This cannot be undone.`)) return
    setBusy(true)
    const { error } = await supabase.from('bills').delete().eq('id', row.bill_id)
    setBusy(false)
    if (error) return setError(error.message)
    await removePhoto(photo)
    toast(`Bill deleted for ${row.renter_name}`)
    onSaved()
  }

  async function save() {
    if (lowReading) {
      setError(t('Reading is lower than last month ({n}). Check the number.', { n: row.previous_reading }))
      return
    }
    setBusy(true)
    const next = await laterBills(row.tenancy_id, month, num(reading) ?? Number(row.previous_reading))
    if (next.error) {
      setBusy(false)
      return setError(next.error)
    }
    if (next.changes.length && !window.confirm(next.say)) return setBusy(false)
    const { data: billId, error } = await supabase.rpc('save_bill', {
      p_tenancy_id: row.tenancy_id,
      p_month: `${month}-01`,
      p_current_reading: num(reading),
      p_rent_amount: Number(rent),
      p_other_amount: num(other) ?? 0,
      p_other_note: null,
    })
    let photoError: string | null = null
    if (!error) {
      for (const c of next.changes) {
        const up = await supabase.from('bills').update({ previous_reading: c.from }).eq('id', c.id)
        if (up.error) photoError = `This bill is saved, but the ${uiMonth(c.month)} bill still starts from the old reading. Tap Update bill to try again. ` + up.error.message
      }
    }
    if (!error && photoFile && billId) {
      try {
        const path = await uploadPhoto(`meter/${row.tenancy_id}`, photoFile)
        const up = await supabase.from('bills').update({ meter_photo_path: path }).eq('id', billId as string)
        if (up.error) throw new Error(up.error.message)
        await removePhoto(photo)
        setPhotoFile(null)
      } catch (e) {
        photoError = 'Bill saved, but the meter photo was not: ' + (e as Error).message
      }
    }
    setBusy(false)
    setError(error?.message ?? photoError)
    if (!error && photoError && next.changes.length) return
    if (!error) {
      setEditing(false)
      toast(row.bill_id ? t('Bill updated') : t('Bill created for {x}', { x: row.renter_name }))
      onSaved()
    }
  }

  const reminders = messages.filter((m) => m.kind === 'reminder').length
  // Overpaid money from earlier bills, already taken off this bill's balance.
  const credit = row.bill_id ? Number(row.total_amount ?? 0) - Number(row.paid_amount ?? 0) - Number(row.balance ?? 0) : 0

  return (
    <div className={`card bill-card ${row.status ?? 'none'}`}>
      <div className="bill-top">
        <Avatar name={row.renter_name} size={44} />
        <div className="who">
          <Link to={`/renters/${row.renter_id}`} className="ellipsis" style={{ display: 'block' }}>
            {row.renter_name}
          </Link>
          <span className="where">
            {t('Flat')} {row.flat_label}, {row.building_name}
          </span>
        </div>
        {row.status ? (
          <span className={`badge status-${row.status}`}>{t(BILL_STATUS_LABEL[row.status])}</span>
        ) : (
          <span className="badge brand">{t('New bill')}</span>
        )}
      </div>

      {Number(row.earlier_due ?? 0) > 0 && (
        <p className="hint amber small" style={{ margin: '10px 0 0' }}>
          <Icon name="alert" size={16} />
          <span className="grow">
            <strong className="num">{t('{x} due from earlier months', { x: inr(row.earlier_due) })}</strong> ({(row.earlier_months ?? []).map((m) => uiMonth(m)).join(', ')}).{' '}
            <Link to={`/payments/new?tenancy=${row.tenancy_id}&bill=${row.earlier_bill_id}`}>{t('Record payment')}</Link>
            {(!row.bill_id || row.status === 'paid') && (
              <>
                {' · '}
                <button className="link xs" onClick={() => send(() => sendReminder(row, settings))}>
                  {t('Remind')}
                </button>
              </>
            )}
          </span>
        </p>
      )}

      {editing ? (
        <div className="bill-form">
          <div className="fields">
            <label>
              {t('Meter reading now (last: {n})', { n: row.previous_reading })}
              <input type="number" inputMode="decimal" step="0.01" min={row.previous_reading} value={reading} onChange={(e) => setReading(e.target.value)} />
            </label>
            <label>
              {t('Rent (₹)')}
              <input type="number" inputMode="numeric" min="0" value={rent} onChange={(e) => setRent(e.target.value)} />
              {partFrom && (
                <small className="muted">
                  {t('Part month: from {d}, {n} of {m} days.', { d: uiDate(partFrom), n: daysInclusive(partFrom, monthEnd(month)), m: daysInMonth(month) })}{' '}
                  <button type="button" className="link xs" onClick={() => setRent(String(row.monthly_rent))}>
                    {t('Charge full month')}
                  </button>
                </small>
              )}
            </label>
            <label>
              {t('Other charges (₹)')}
              <input type="number" inputMode="numeric" min="0" value={other} onChange={(e) => setOther(e.target.value)} />
            </label>
          </div>
          <label className="photo-pick">
            <Icon name="upload" size={18} />
            <span className="grow">
              {photoFile ? photoFile.name : t(photo ? 'Replace meter photo' : 'Add meter photo (optional)')}
              <small className="muted">, {t('proof of the reading, kept with the bill')}</small>
            </span>
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
          </label>
          {row.rate_per_unit == null && (
            <p className="error small">
              {t('No electricity rate is set for {b}, so units cannot be charged.', { b: row.building_name })}{' '}
              <Link to={`/buildings/${row.building_id}`}>{t('Set the rate')}</Link>
            </p>
          )}
          <div className="preview-total">
            <span className="small">
              {units != null && units >= 0 && row.rate_per_unit != null ? (
                <>
                  {t('{n} units', { n: units })} × {inr(row.rate_per_unit)} = {inr(units * Number(row.rate_per_unit))}
                </>
              ) : (
                t('Total')
              )}
            </span>
            <strong className="num">{lowReading ? '—' : inr(preview)}</strong>
          </div>
          {lowReading && (
            <p className="error small">
              {t('Reading is lower than last month ({n}). Check the number.', { n: row.previous_reading })}
            </p>
          )}
          {error && <ErrorNote className="small">{error}</ErrorNote>}
          <div className="actions">
            <button disabled={busy || lowReading} onClick={save}>
              <Icon name="check" size={18} />
              {t(busy ? 'Saving…' : row.bill_id ? 'Update bill' : 'Create bill')}
            </button>
            {row.bill_id && (
              <button className="secondary" onClick={() => setEditing(false)}>
                {t('Cancel')}
              </button>
            )}
            {row.bill_id && (
              <button className="link sm danger-text" disabled={busy} onClick={removeBill}>
                <Icon name="trash" size={16} /> {t('Delete bill')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="bill-amount">
            <div>
              <div className="total num">{inr(row.total_amount)}</div>
              <div className="meta">
                {t('Paid {a}, due {d}', { a: inr(row.paid_amount), d: uiDate(row.due_date) })}
                {credit >= 0.5 && `, ${t('{a} paid extra last time', { a: inr(credit) })}`}
              </div>
            </div>
            <button className="link sm" onClick={() => setEditing(true)}>
              <Icon name="edit" size={16} /> {t('Edit')}
            </button>
          </div>
          <div className="breakdown">
            <div>
              <span>{t('Rent')}</span>
              <strong className="num">{inr(row.rent_amount)}</strong>
            </div>
            <div>
              <span>{t('Electricity')}</span>
              <strong className="num">{inr(row.electricity_amount ?? 0)}</strong>
              {row.units != null && row.current_reading != null && (
                <em>
                  {row.current_reading} − {row.previous_reading} = {t('{n} units', { n: row.units })}
                </em>
              )}
              {photo && (
                <button className="link xs" onClick={() => openPhoto(photo).catch((e: Error) => setError(e.message))}>
                  <Icon name="eye" size={14} /> {t('Meter photo')}
                </button>
              )}
            </div>
            <div>
              <span>{t('Other')}</span>
              <strong className="num">{inr(row.other_amount ?? 0)}</strong>
            </div>
          </div>
          {row.status !== 'paid' && (
            <div className="actions">
              <Link className="button sm" to={`/payments/new?tenancy=${row.tenancy_id}&bill=${row.bill_id}`}>
                <Icon name="rupee" size={16} /> {t('Record payment')}
              </Link>
              <button className="secondary sm" onClick={() => send(() => sendBill(row, settings))}>
                <Icon name="send" size={16} /> {t('Send bill')}
              </button>
              <button className="secondary sm" onClick={() => send(() => sendReminder(row, settings))}>
                <Icon name="bell" size={16} /> {t('Remind')}
              </button>
              <button className="link sm" onClick={() => send(() => sendReminder(row, settings, 'sms'))}>
                <Icon name="sms" size={16} /> SMS
              </button>
            </div>
          )}
          {(lastBill || lastReminder) && (
            <div className="sent-log">
              {lastBill && <span className="badge blue plain">{t('Bill sent {d}', { d: when(lastBill.sent_at) })}</span>}
              {lastReminder && (
                <span className="badge plain">
                  {t(lastReminder.channel === 'email' ? 'Reminded by email {d}' : 'Reminded {d}', { d: when(lastReminder.sent_at) })}
                  {reminders > 1 && ` (${reminders}×)`}
                </span>
              )}
            </div>
          )}
          {error && <ErrorNote className="small">{error}</ErrorNote>}
        </>
      )}
    </div>
  )
}

/**
 * Bills after this month that were worked out from this month's reading. When
 * the reading is corrected they must start from the new one, or the same units
 * are charged twice (or missed).
 */
async function laterBills(tenancyId: string, month: string, from: number) {
  const { data, error } = await supabase
    .from('bills')
    .select('id, billing_month, previous_reading, current_reading, rate_per_unit')
    .eq('tenancy_id', tenancyId)
    .gt('billing_month', `${month}-01`)
    .order('billing_month')
  const changes: { id: string; month: string; from: number }[] = []
  const lines: string[] = []
  if (error) return { changes, say: '', error: error.message }
  for (const b of data as { id: string; billing_month: string; previous_reading: number; current_reading: number | null; rate_per_unit: number | null }[]) {
    if (b.current_reading != null && Number(b.current_reading) < from) {
      return { changes: [], say: '', error: `This reading is higher than the ${uiMonth(b.billing_month)} reading (${b.current_reading}). Check the number, or correct that bill first.` }
    }
    if (Number(b.previous_reading) !== from) {
      changes.push({ id: b.id, month: b.billing_month, from })
      if (b.current_reading != null) {
        const rate = Number(b.rate_per_unit ?? 0)
        const cost = (start: number) => inr(Math.round((Number(b.current_reading) - start) * rate * 100) / 100)
        lines.push(`${uiMonth(b.billing_month)} electricity changes from ${cost(Number(b.previous_reading))} to ${cost(from)}.`)
      }
    }
    // The bill after the next reading does not depend on this one.
    if (b.current_reading != null) break
  }
  const say = `The next bill starts from this reading, so it will be corrected too. ${lines.join(' ')}\n\nSave both? If you already sent that bill, send it again.`
  return { changes, say, error: null }
}

/**
 * Step through every unpaid renter and open WhatsApp with their reminder
 * (amount, UPI link) ready; the admin only taps Send in WhatsApp each time.
 */
function ReminderRun({
  settings,
  unpaid,
  emails,
  messages,
  onSent,
}: {
  settings: Settings
  unpaid: SheetRow[]
  emails: Record<string, string | null>
  messages: BillMessage[]
  onSent: () => void
}) {
  const [step, setStep] = useState<number | null>(null)
  const day = Number(settings.auto_reminder_day || 5)
  const emailOn = (settings.auto_reminder_enabled ?? 'false') === 'true'
  // Reminded in the last 7 days: skip for now. Older reminders don't count, so a
  // renter who still hasn't paid comes up again a week later.
  const weekAgo = Date.now() - 7 * 864e5
  const reminded = (r: SheetRow) =>
    messages.some((m) => m.bill_id === (r.bill_id ?? r.earlier_bill_id) && m.kind === 'reminder' && new Date(m.sent_at).getTime() >= weekAgo)
  const list = unpaid.filter((r) => r.renter_whatsapp && !(emailOn && emails[r.renter_id]?.trim()))
  const noPhone = unpaid.filter((r) => !r.renter_whatsapp).length
  const left = list.filter((r) => !reminded(r)).length
  const owing = tn(unpaid.length, '1 renter has not paid in full.', '{n} renters have not paid in full.')
  const recent = left < list.length ? t('{n} reminded in the last 7 days.', { n: list.length - left }) : ''
  const current = step != null ? list[step] : null

  async function sendCurrent() {
    if (!current) return
    try {
      await sendReminder(current, settings)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    next()
  }
  function next() {
    if (step == null) return
    if (step + 1 >= list.length) {
      setStep(null)
      toast(t('That was the last one'))
      onSent()
    } else setStep(step + 1)
  }

  if ((settings.whatsapp_mode ?? 'manual') === 'automatic' && !current) {
    return (
      <div className="hint row wrap" style={{ alignItems: 'center' }}>
        <Icon name="bell" size={18} />
        <span className="grow">
          <strong>{owing}</strong> {t('Automatic WhatsApp reminders go out on day {d} at 8 PM. To send one now, tap Remind on a bill.', { d: day })} {recent}
        </span>
      </div>
    )
  }
  if (!list.length) return null
  if (!current) {
    return (
      <div className="hint row wrap" style={{ alignItems: 'center' }}>
        <Icon name="bell" size={18} />
        <span className="grow">
          <strong>{owing}</strong> {t('Send each one a WhatsApp reminder with the amount and a UPI link.')} {recent}
          {noPhone ? ` ${tn(noPhone, '1 has no WhatsApp number saved.', '{n} have no WhatsApp number saved.')}` : ''}
        </span>
        <button className="whatsapp sm" onClick={() => setStep(Math.max(0, list.findIndex((r) => !reminded(r))))}>
          <Icon name="send" size={16} /> {t('Send reminders')} ({left || list.length})
        </button>
      </div>
    )
  }
  return (
    <div className="card row wrap" style={{ alignItems: 'center', gap: 12 }}>
      <Avatar name={current.renter_name} size={44} />
      <div className="grow">
        <strong>
          {t('{a} of {b}', { a: step! + 1, b: list.length })}: {current.renter_name}
        </strong>
        <div className="muted small">
          {t('Flat')} {current.flat_label}, {current.building_name}. {t('Pending')}: {inr(totalDue(current))}
          {reminded(current) ? `. ${t('Reminded in the last 7 days')}` : ''}
        </div>
      </div>
      <div className="actions">
        <button className="whatsapp sm" onClick={sendCurrent}>
          <Icon name="send" size={16} /> {t('Open WhatsApp')}
        </button>
        <button className="secondary sm" onClick={next}>
          {t('Skip')}
        </button>
        <button className="link sm" onClick={() => setStep(null)}>
          {t('Stop')}
        </button>
      </div>
    </div>
  )
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
