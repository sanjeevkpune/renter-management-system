import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { Avatar, EmptyState, MonthSwitcher, PageHeader, Progress, Skeleton, StatCard } from '../components/ui'
import { toast } from '../components/Toaster'
import { sendBill, sendReminder } from '../lib/bill'
import { BILL_STATUS_LABEL, daysInMonth, daysInclusive, inr, monthEnd, num, ordinal, showDate, today } from '../lib/format'
import { loadSettings, supabase, type Settings, type SheetRow } from '../lib/supabase'
import { openPhoto, removePhoto, uploadPhoto } from '../lib/photos'
import { t, uiMonth } from '../lib/prefs'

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
  const [rows, setRows] = useState<SheetRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [settings, setSettings] = useState<Settings>({})
  const [messages, setMessages] = useState<BillMessage[]>([])
  const [emails, setEmails] = useState<Record<string, string | null>>({})
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const [starts, setStarts] = useState<Record<string, string>>({})
  const unpaidOnly = params.get('unpaid') === '1'
  const readingsOnly = params.get('readings') === '1'

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('month_sheet', { p_month: `${month}-01` })
    const sheet = (data as SheetRow[]) ?? []
    // Move-in dates first, so a first-month bill can suggest part-month rent.
    if (sheet.length) {
      const st = await supabase.from('tenancies').select('id, start_date').in('id', sheet.map((r) => r.tenancy_id))
      setStarts(Object.fromEntries(((st.data ?? []) as { id: string; start_date: string }[]).map((x) => [x.id, x.start_date])))
    }
    setRows(sheet)
    setError(error?.message ?? null)
    const ids = sheet.map((r) => r.bill_id).filter(Boolean) as string[]
    if (ids.length) {
      const ph = await supabase.from('bills').select('id, meter_photo_path').in('id', ids)
      setPhotos(Object.fromEntries(((ph.data ?? []) as { id: string; meter_photo_path: string | null }[]).map((x) => [x.id, x.meter_photo_path])))
      const m = await supabase
        .from('renter_messages')
        .select('bill_id, kind, channel, auto, status, sent_at, created_at')
        .in('bill_id', ids)
        .in('kind', ['bill', 'reminder'])
        .in('status', ['sent', 'queued', 'sending'])
        .order('created_at', { ascending: false })
      setMessages(((m.data ?? []) as (BillMessage & { created_at: string })[]).map((x) => ({ ...x, sent_at: x.sent_at ?? x.created_at })))
    } else setMessages([])
    const renterIds = [...new Set(sheet.map((r) => r.renter_id))]
    if (renterIds.length) {
      const e = await supabase.from('renters').select('id, email').in('id', renterIds)
      setEmails(Object.fromEntries(((e.data ?? []) as { id: string; email: string | null }[]).map((x) => [x.id, x.email])))
    }
    setLoading(false)
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    loadSettings().then(setSettings)
  }, [])

  const buildings = useMemo(() => [...new Map(rows.map((r) => [r.building_id, r.building_name])).entries()], [rows])
  const inBuilding = rows.filter((r) => !building || r.building_id === building)
  const unpaid = inBuilding.filter((r) => r.bill_id && r.status !== 'paid')
  const overdue = unpaid.filter((r) => r.status === 'overdue')
  const needReading = inBuilding.filter((r) => !r.bill_id)
  const shown = readingsOnly ? needReading : unpaidOnly ? unpaid : inBuilding
  const billed = inBuilding.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const collected = inBuilding.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
  const missing = inBuilding.filter((r) => !r.bill_id).length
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
        <StatCard icon="clock" tone="amber" label={t('Pending')} value={inr(Math.round(pending))} />
      </div>
      <div style={{ marginTop: 12 }}>
        <Progress value={billed ? (collected / billed) * 100 : 0} tone="green" />
      </div>
      <div className="filter-bar">
        {buildings.length > 1 && (
          <div className="tabs">
            <button className={!building ? 'tab active' : 'tab'} onClick={() => set('building', '')}>
              {t('All')}
            </button>
            {buildings.map(([id, name]) => (
              <button key={id} className={building === id ? 'tab active' : 'tab'} onClick={() => set('building', id)}>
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
              Add your UPI ID or QR code in <Link to="/settings">Settings</Link> to put a pay-by-UPI link and QR code on bills and reminders.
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
                ? t('Showing only the {n} flat(s) that still need this month’s meter reading.', { n: missing })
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
              <span>{t('Enter this month’s meter reading for {n} flat(s) to create their bills.', { n: missing })}</span>
            </button>
          )
        )}
        {error && <p className="error">{error}</p>}
        {loading && rows.length === 0 && <Skeleton rows={4} />}
        {!loading && !readingsOnly && shown.length === 0 && (
          <EmptyState icon="receipt" title={t(unpaidOnly ? 'All bills are paid' : 'No renters this month')}>
            {t(unpaidOnly ? 'Nothing is pending for this month.' : 'Move a renter into a flat to start billing.')}
          </EmptyState>
        )}
        <div className="bills-grid">
          {shown.map((r) => (
            <BillCard
              key={r.tenancy_id}
              row={r}
              month={month}
              settings={settings}
              messages={messages.filter((m) => m.bill_id === r.bill_id)}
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
      setError(`The reading can't be less than last month's (${row.previous_reading}). If the meter was replaced, ask your developer to reset it.`)
      return
    }
    setBusy(true)
    const { data: billId, error } = await supabase.rpc('save_bill', {
      p_tenancy_id: row.tenancy_id,
      p_month: `${month}-01`,
      p_current_reading: num(reading),
      p_rent_amount: Number(rent),
      p_other_amount: num(other) ?? 0,
      p_other_note: null,
    })
    let photoError: string | null = null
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
    if (!error) {
      setEditing(false)
      toast(row.bill_id ? 'Bill updated' : `Bill created for ${row.renter_name}`)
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
            <Icon name="building" size={14} /> {row.building_name} · {t('Flat')} {row.flat_label}
          </span>
        </div>
        {row.status ? (
          <span className={`badge status-${row.status}`}>{t(BILL_STATUS_LABEL[row.status])}</span>
        ) : (
          <span className="badge brand">{t('New bill')}</span>
        )}
      </div>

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
                  {t('Part month: from {d}, {n} of {m} days.', { d: showDate(partFrom), n: daysInclusive(partFrom, monthEnd(month)), m: daysInMonth(month) })}{' '}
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
              <small className="muted"> · {t('proof of the reading, kept with the bill')}</small>
            </span>
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
          </label>
          {row.rate_per_unit == null && <p className="error small">Set an electricity rate for {row.building_name} first (Buildings page).</p>}
          <div className="preview-total">
            <span className="small">
              {units != null && units >= 0 && row.rate_per_unit != null ? (
                <>
                  {units} units × {inr(row.rate_per_unit)} = {inr(units * Number(row.rate_per_unit))}
                </>
              ) : (
                'Total'
              )}
            </span>
            <strong className="num">{lowReading ? '—' : inr(preview)}</strong>
          </div>
          {lowReading && (
            <p className="error small">
              {t('Reading is lower than last month ({n}). Check the number.', { n: row.previous_reading })}
            </p>
          )}
          {error && <p className="error small">{error}</p>}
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
                {t('Paid {a} · due {d}', { a: inr(row.paid_amount), d: showDate(row.due_date) })}
                {credit >= 0.5 && ` · ${t('{a} paid extra last time', { a: inr(credit) })}`}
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
                  {row.current_reading} − {row.previous_reading} = {row.units} u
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
              {lastBill && <span className="badge blue plain">Bill sent {when(lastBill.sent_at)}</span>}
              {lastReminder && (
                <span className="badge plain">
                  Reminded{lastReminder.channel === 'email' ? ' by email' : ''} {when(lastReminder.sent_at)}
                  {reminders > 1 && ` (${reminders}×)`}
                </span>
              )}
            </div>
          )}
          {error && <p className="error small">{error}</p>}
        </>
      )}
    </div>
  )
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
    messages.some((m) => m.bill_id === r.bill_id && m.kind === 'reminder' && new Date(m.sent_at).getTime() >= weekAgo)
  const list = unpaid.filter((r) => r.renter_whatsapp && !(emailOn && emails[r.renter_id]?.trim()))
  const noPhone = unpaid.filter((r) => !r.renter_whatsapp).length
  const left = list.filter((r) => !reminded(r)).length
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
      toast('Reminder list finished')
      onSent()
    } else setStep(step + 1)
  }

  if ((settings.whatsapp_mode ?? 'manual') === 'automatic' && !current) {
    return (
      <div className="hint row wrap" style={{ alignItems: 'center' }}>
        <Icon name="bell" size={18} />
        <span className="grow">
          {unpaid.length} renter(s) have not paid in full. Automatic WhatsApp reminders go out on the {ordinal(day)} at 8 PM
          {left < list.length ? ` (${list.length - left} reminded in the last 7 days)` : ''}. You can still send one by hand with Remind.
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
          {unpaid.length} renter(s) have not paid in full
          {left < list.length ? `, ${list.length - left} reminded in the last 7 days` : ''}. Rent is due by the {ordinal(day)}: send each one a WhatsApp
          reminder with the amount and a UPI pay link.
          {noPhone ? ` ${noPhone} have no WhatsApp number saved.` : ''}
        </span>
        <button className="whatsapp sm" onClick={() => setStep(Math.max(0, list.findIndex((r) => !reminded(r))))}>
          <Icon name="send" size={16} /> Send WhatsApp reminders ({left || list.length})
        </button>
      </div>
    )
  }
  return (
    <div className="card row wrap" style={{ alignItems: 'center', gap: 12 }}>
      <Avatar name={current.renter_name} size={44} />
      <div className="grow">
        <strong>
          {step! + 1} of {list.length}: {current.renter_name}
        </strong>
        <div className="muted small">
          {current.building_name} · Flat {current.flat_label} · {inr(current.balance ?? current.total_amount)} pending
          {reminded(current) ? ' · reminded in the last 7 days' : ''}
        </div>
      </div>
      <div className="actions">
        <button className="whatsapp sm" onClick={sendCurrent}>
          <Icon name="send" size={16} /> Open WhatsApp
        </button>
        <button className="secondary sm" onClick={next}>
          Skip
        </button>
        <button className="link sm" onClick={() => setStep(null)}>
          Stop
        </button>
      </div>
    </div>
  )
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
