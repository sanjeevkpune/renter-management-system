import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import { Avatar, Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
import { sendReminder } from '../lib/bill'
import { BILL_STATUS_LABEL, inr, today } from '../lib/format'
import { t, uiMonth, usePrefs } from '../lib/prefs'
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
    supabase.rpc('month_sheet', { p_month: `${month}-01` }).then(({ data, error }) => {
      setRows((data as SheetRow[]) ?? [])
      setError(error?.message ?? null)
    })
    loadSettings().then(setSettings)
  }, [month])

  const sheet = rows ?? []
  const billed = sheet.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const collected = sheet.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
  const unpaid = sheet.filter((r) => r.bill_id && r.status !== 'paid')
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
          <button className="glass chip" onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}>
            {lang === 'hi' ? 'English' : 'हिंदी'}
          </button>
        </div>
        <div className="big num" style={{ marginTop: 10 }}>
          {inr(Math.round(collected))}
        </div>
        <div className="label">{t('collected of {total}', { total: inr(Math.round(billed)) })}</div>
      </section>

      {error && <p className="error">{error}</p>}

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
          <Icon name="zap" size={22} /> {t('{n} flat(s) still need this month’s meter reading. Tap to enter.', { n: missing })}
        </Link>
      )}

      <section className="stack">
        <h2>{t('Still to collect')}</h2>
        {rows == null ? (
          <Skeleton rows={3} />
        ) : unpaid.length === 0 ? (
          <p className="hint">
            <Icon name="check" size={22} /> {missing ? t('No unpaid bills yet') : t('Everyone has paid 🎉')}
          </p>
        ) : (
          unpaid.map((r) => (
            <div key={r.tenancy_id} className="card simple-row">
              <div className="row">
                <Avatar name={r.renter_name} size={52} />
                <div className="grow">
                  <strong className="ellipsis" style={{ display: 'block' }}>
                    {r.renter_name}
                  </strong>
                  <span className="muted">
                    {r.building_name} · {t('Flat')} {r.flat_label}
                  </span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <strong className="num" style={{ fontSize: '1.3rem' }}>
                    {inr(r.balance)}
                  </strong>
                  {r.status && <div className={`badge status-${r.status}`}>{t(BILL_STATUS_LABEL[r.status])}</div>}
                </div>
              </div>
              <div className="simple-actions">
                <Link className="button" to={`/payments/new?tenancy=${r.tenancy_id}&bill=${r.bill_id}`}>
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
