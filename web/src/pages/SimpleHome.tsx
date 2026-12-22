import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon, { type IconName } from '../components/Icon'
import { Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
import { sendReminder } from '../lib/bill'
import { billToPay, isLate, owes, totalDue, withEarlierDues } from '../lib/dues'
import { BILL_STATUS_LABEL, inr, today } from '../lib/format'
import { t, tn, uiMonth, usePrefs } from '../lib/prefs'
import { loadSettings, supabase, type Settings, type SheetRow } from '../lib/supabase'

/**
 * The simple home screen: a few big buttons and the list of who still has to
 * pay, with one-tap "Paid" and "WhatsApp reminder" for each renter.
 */
export default function SimpleHome() {
  const month = today().slice(0, 7)
  const { lang, setLang } = usePrefs()
  const [rows, setRows] = useState<SheetRow[] | null>(null)
  const [settings, setSettings] = useState<Settings>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.rpc('month_sheet', { p_month: `${month}-01` }).then(async ({ data, error }) => {
      let sheet = (data as SheetRow[]) ?? []
      let problem = error?.message ?? null
      try {
        sheet = await withEarlierDues(sheet, month)
      } catch (e) {
        problem ??= (e as Error).message
      }
      setRows(sheet)
      setError(problem)
    })
    loadSettings().then(setSettings)
  }, [month])

  const sheet = rows ?? []
  const billed = sheet.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const collected = sheet.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
  const unpaid = sheet.filter(owes)
  const missing = sheet.filter((r) => !r.bill_id).length

  async function remind(r: SheetRow) {
    try {
      await sendReminder(r, settings)
      toast(t('Reminder opened in WhatsApp'))
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const tiles: [string, string, IconName, string][] = [
    ['/bills?readings=1', t('Enter meter readings'), 'zap', 'tone-brand'],
    ['/bills?unpaid=1', t('Who has not paid'), 'alert', 'tone-red'],
    ['/expenses', t('Add expense'), 'wallet', 'tone-amber'],
    ['/renters', t('Renters'), 'users', 'tone-violet'],
  ]

  return (
    <div className="stack-lg simple-home">
      <section className="hero">
        <div className="row-between wrap">
          <h1>{uiMonth(month)}</h1>
          <button className="on-night" lang={lang === 'hi' ? 'en' : 'hi'} onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}>
            {lang === 'hi' ? 'English' : 'हिंदी'}
          </button>
        </div>
        <div className="big num" style={{ marginTop: 10 }}>
          {inr(Math.round(collected))}
        </div>
        <div className="label">{t('collected of {total}', { total: inr(Math.round(billed)) })}</div>
      </section>

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="big-tiles">
        {tiles.map(([to, label, icon, tone]) => (
          <Link key={to} to={to} className="big-tile">
            <span className={`stat-icon ${tone}`}>
              <Icon name={icon} size={30} />
            </span>
            {label}
          </Link>
        ))}
      </div>

      {missing > 0 && (
        <Link to="/bills?readings=1" className="hint amber" style={{ textDecoration: 'none' }}>
          <Icon name="zap" size={22} /> {tn(missing, '1 flat still needs this month’s meter reading. Tap to enter.', '{n} flats still need this month’s meter reading. Tap to enter.')}
        </Link>
      )}

      <section className="stack">
        <h2>{t('Still to collect')}</h2>
        {rows == null ? (
          <Skeleton rows={3} />
        ) : error ? null : sheet.length === 0 ? (
          <p className="hint">
            <Icon name="users" size={22} /> {t('Move a renter into a flat to start billing.')}
          </p>
        ) : unpaid.length === 0 ? (
          <p className="hint">
            <Icon name="check" size={22} /> {missing ? t('No unpaid bills yet') : t('Everyone has paid')}
          </p>
        ) : (
          unpaid.map((r) => ({ r, status: isLate(r) ? 'overdue' as const : r.status })).map(({ r, status }) => (
            <div key={r.tenancy_id} className="card simple-row">
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <strong style={{ display: 'block', fontSize: '1.15rem', lineHeight: 1.3 }}>{r.renter_name}</strong>
                  <span className="muted">
                    {t('Flat')} {r.flat_label}, {r.building_name}
                    {r.earlier_due ? <><br />{t('{x} from earlier months', { x: inr(r.earlier_due) })}</> : null}
                  </span>
                </div>
                <div style={{ display: 'grid', justifyItems: 'end', gap: 4, flex: 'none' }}>
                  <strong className="num" style={{ fontSize: '1.3rem' }}>
                    {inr(totalDue(r))}
                  </strong>
                  {status && <div className={`badge status-${status}`}>{t(BILL_STATUS_LABEL[status])}</div>}
                </div>
              </div>
              <div className="simple-actions">
                <Link className="button" to={`/payments/new?tenancy=${r.tenancy_id}&bill=${billToPay(r)}`}>
                  <Icon name="check" size={22} /> {t('Got payment')}
                </Link>
                <button className="whatsapp" onClick={() => remind(r)}>
                  <Icon name="send" size={22} /> {t('WhatsApp reminder')}
                </button>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  )
}
