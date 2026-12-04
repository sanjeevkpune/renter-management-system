import { useState, type FormEvent } from 'react'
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
    <div className="center-page">
      <div className="card narrow">
        <h1>Renter Management</h1>
        {step === 'email' ? (
          <form onSubmit={sendCode}>
            <label>
              Email
              <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button disabled={busy}>{busy ? 'Sending…' : 'Send login code'}</button>
          </form>
        ) : (
          <form onSubmit={verify}>
            <p className="muted">We emailed a code to {email}.</p>
            <label>
              Login code
              <input inputMode="numeric" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <button disabled={busy}>{busy ? 'Checking…' : 'Log in'}</button>
            <button type="button" className="link" onClick={() => setStep('email')}>
              Use a different email
            </button>
          </form>
        )}
        {error && <p className="error">{error}</p>}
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
