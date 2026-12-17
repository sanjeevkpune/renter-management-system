import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import { Avatar, PageHeader, Section } from '../components/ui'
import { toast } from '../components/Toaster'
import { useAuth } from '../lib/auth'
import { loadSettings, supabase, type Settings as S } from '../lib/supabase'
import { AutoMessageSettings, UpiSettings } from '../components/PaymentSettings'
import PrefsCard from '../components/PrefsCard'
import { t } from '../lib/prefs'

const FIELDS: [string, string][] = [
  ['owner_name', 'Name printed on receipts'],
  ['owner_address', 'Address'],
  ['owner_phone', 'Phone'],
  ['receipt_footer', 'Line at the bottom of receipts'],
]

export default function Settings() {
  const { profile, signOut } = useAuth()
  const [values, setValues] = useState<S>({})
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadSettings().then(setValues)
  }, [])

  async function save(e: FormEvent) {
    e.preventDefault()
    const rows = FIELDS.map(([key]) => ({ key, value: values[key]?.trim() || null, updated_at: new Date().toISOString() }))
    const { error } = await supabase.from('app_settings').upsert(rows)
    setError(error?.message ?? null)
    setSaved(!error)
    if (!error) toast('Settings saved')
  }

  const name = profile?.full_name || profile?.email || ''

  return (
    <div className="narrow-page" style={{ maxWidth: 760 }}>
      <PageHeader title={t('More')} subtitle={t('Everything else, and your settings')} />
      <div className="tiles">
        {TILES.map(([to, title, sub, icon, tone]) => (
          <Link key={to} to={to} className="tile">
            <span className={`stat-icon tone-${tone}`}>
              <Icon name={icon} size={18} />
            </span>
            <strong>{t(title)}</strong>
            <span className="muted">{t(sub)}</span>
          </Link>
        ))}
      </div>

      <Section title={t('Display')}>
        <PrefsCard />
      </Section>

      <Section title={t('Receipt and bill details')}>
        <form onSubmit={save} className="card form-grid two">
          {FIELDS.map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                value={values[key] ?? ''}
                onChange={(e) => {
                  setSaved(false)
                  setValues({ ...values, [key]: e.target.value })
                }}
              />
            </label>
          ))}
          {error && <p className="error span-2">{error}</p>}
          <div className="span-2">
            <button>
              <Icon name="check" size={16} /> {saved ? 'Saved' : 'Save'}
            </button>
          </div>
        </form>
      </Section>

      <UpiSettings />

      <AutoMessageSettings />

      <Section title={t('Account')}>
        <div className="card row wrap">
          <Avatar name={name} size={44} />
          <div className="grow">
            <strong>{profile?.full_name ?? 'You'}</strong>
            <div className="muted small">{profile?.email}</div>
          </div>
          <button className="danger-soft" onClick={signOut}>
            <Icon name="logout" size={16} /> {t('Log out')}
          </button>
        </div>
      </Section>
    </div>
  )
}

const TILES: [string, string, string, IconName, string][] = [
  ['/expenses', 'Expenses', 'Repairs, tax, bills', 'wallet', 'amber'],
  ['/reports', 'Reports', 'Yearly profit & CSV', 'chart', 'violet'],
  ['/admins', 'Admins', 'Family who can use the app', 'shield', 'blue'],
  ['/bills?unpaid=1', 'Reminders', 'Who still has to pay', 'bell', 'red'],
]
