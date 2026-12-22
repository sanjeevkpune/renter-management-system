import { useState, type FormEvent } from 'react'
import ErrorNote from '../components/ErrorNote'
import Facade, { type FlatWindow, type WindowState } from '../components/Facade'
import Mark from '../components/Mark'
import { t } from '../lib/prefs'
import Icon from '../components/Icon'
import { supabase } from '../lib/supabase'

// Login with a 6-digit code sent by email. Works the same on the laptop and
// inside the Android app (no redirect links needed).
export default function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function sendCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase() })
    setBusy(false)
    if (error) setError(friendly(error.message))
    else setStep('code')
  }

  async function verify(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: code.trim(),
      type: 'email',
    })
    setBusy(false)
    if (error) setError(friendly(error.message))
  }

  return (
    <div className="login-page">
      <div className="login-art">
        <Mark size={52} />
        <h1>{t('See who has paid at a glance.')}</h1>
        <p>{t('Rent, electricity bills, receipts and WhatsApp reminders for every flat you let.')}</p>
        <div className="street" aria-hidden="true">
          {STREET.map((flats, i) => (
            <Facade key={i} flats={flats} />
          ))}
        </div>
      </div>
      <div className="login-form-wrap">
        <div className="card login-card">
          {step === 'email' ? (
            <form onSubmit={sendCode}>
              <div>
                <h2>{t('Log in')}</h2>
                <p className="muted small" style={{ marginTop: 4 }}>
                  {t("We'll email you a 6-digit login code.")}
                </p>
              </div>
              <label>
                {t('Email')}
                <input type="email" required autoFocus placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button className="block" disabled={busy}>
                <Icon name="mail" size={18} /> {t(busy ? 'Sending…' : 'Email me a code')}
              </button>
            </form>
          ) : (
            <form onSubmit={verify}>
              <div>
                <h2>{t('Check your email')}</h2>
                <p className="muted small" style={{ marginTop: 4 }}>
                  {t('Enter the 6-digit code we sent to')} <strong>{email}</strong>. {t('It can take a minute. Look in spam too.')}
                </p>
              </div>
              <label>
                {t('Login code')}
                <input className="otp" inputMode="numeric" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
              </label>
              <button className="block" disabled={busy}>
                <Icon name="key" size={18} /> {t(busy ? 'Checking…' : 'Log in')}
              </button>
              <button type="button" className="link" onClick={() => setStep('email')}>
                {t('Use a different email')}
              </button>
            </form>
          )}
          {error && (
            <div style={{ marginTop: 14 }}>
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** A drawing for the login page only; not real flats. */
const STREET: FlatWindow[][] = [
  ['paid', 'paid', 'vacant', 'paid'],
  ['paid', 'due', 'paid', 'paid', 'paid', 'paid', 'part', 'paid', 'paid'],
  ['paid', 'paid', 'paid', 'due', 'paid', 'paid'],
].map((b) => b.map((state, i) => ({ id: String(i), label: String(i + 1), state: state as WindowState })))

function friendly(message: string) {
  if (/not invited|Database error saving new user/i.test(message)) {
    return 'This email has not been invited. Ask the master admin to add you.'
  }
  if (/expired|invalid/i.test(message) && /token|otp/i.test(message)) {
    return t('That code is wrong or has expired. Check the newest email, or go back and ask for a new code.')
  }
  if (/rate limit|seconds/i.test(message)) return t('Too many codes asked for. Wait a minute, then try again.')
  return message
}
