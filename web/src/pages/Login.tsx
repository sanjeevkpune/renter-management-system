import { useState, type FormEvent } from 'react'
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
        <span className="brand-mark">
          <Icon name="building" size={26} />
        </span>
        <h1>Your rentals, beautifully in order.</h1>
        <p>Bills, rent, electricity, receipts and reports for every flat, in one place.</p>
        <div className="feature-chips">
          <span className="glass">UPI QR bills</span>
          <span className="glass">WhatsApp reminders</span>
          <span className="glass">PDF receipts</span>
        </div>
      </div>
      <div className="login-form-wrap">
        <div className="card login-card">
          {step === 'email' ? (
            <form onSubmit={sendCode}>
              <div>
                <h2>Welcome back</h2>
                <p className="muted small" style={{ marginTop: 4 }}>
                  We'll email you a 6-digit login code.
                </p>
              </div>
              <label>
                Email
                <input type="email" required autoFocus placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button className="block" disabled={busy}>
                <Icon name="mail" size={18} /> {busy ? 'Sending…' : 'Send login code'}
              </button>
            </form>
          ) : (
            <form onSubmit={verify}>
              <div>
                <h2>Check your email</h2>
                <p className="muted small" style={{ marginTop: 4 }}>
                  We emailed a code to <strong>{email}</strong>.
                </p>
              </div>
              <label>
                Login code
                <input className="otp" inputMode="numeric" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
              </label>
              <button className="block" disabled={busy}>
                <Icon name="key" size={18} /> {busy ? 'Checking…' : 'Log in'}
              </button>
              <button type="button" className="link" onClick={() => setStep('email')}>
                Use a different email
              </button>
            </form>
          )}
          {error && (
            <p className="error" style={{ marginTop: 14 }}>
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function friendly(message: string) {
  if (/not invited|Database error saving new user/i.test(message)) {
    return 'This email has not been invited. Ask the master admin to add you.'
  }
  return message
}
