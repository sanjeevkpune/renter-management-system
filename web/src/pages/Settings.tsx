import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { loadSettings, supabase, type Settings as S } from '../lib/supabase'

const FIELDS: [string, string][] = [
  ['owner_name', 'Name printed on receipts'],
  ['owner_address', 'Address'],
  ['owner_phone', 'Phone'],
  ['upi_id', 'Your UPI ID (for payment links)'],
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
  }

  return (
    <div className="narrow-page">
      <h2>More</h2>
      <p>
        <Link className="button secondary" to="/admins">
          Admins (family members who can use the app)
        </Link>
      </p>
      <h3>Receipt and bill details</h3>
      <form onSubmit={save}>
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
        {error && <p className="error">{error}</p>}
        <button>{saved ? 'Saved ✓' : 'Save'}</button>
      </form>
      <h3>Account</h3>
      <p className="muted">Logged in as {profile?.email}</p>
      <button className="secondary" onClick={signOut}>
        Log out
      </button>
    </div>
  )
}
