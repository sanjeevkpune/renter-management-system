import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Icon from './Icon'
import { toast } from './Toaster'
import { Section } from './ui'
import { ordinal } from '../lib/format'
import { loadSettings, supabase, type Settings } from '../lib/supabase'
import { upiLink, upiQrDataUrl, uploadedQrDataUrl } from '../lib/upi'

async function saveSettings(values: Record<string, string | null>) {
  const now = new Date().toISOString()
  const { error } = await supabase.from('app_settings').upsert(Object.entries(values).map(([key, value]) => ({ key, value, updated_at: now })))
  if (error) throw new Error(error.message)
}

/** UPI ID and/or the owner's own UPI QR code image, used on bills, reminders and the payment screen. */
export function UpiSettings() {
  const [s, setS] = useState<Settings>({})
  const [upi, setUpi] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [uploaded, setUploaded] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const v = await loadSettings()
    setS(v)
    setUpi(v.upi_id ?? '')
    setUploaded(await uploadedQrDataUrl(v))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const link = upiLink({ ...s, upi_id: upi.trim() || null }, 1, 'Test')
    if (!link) return setPreview(null)
    upiQrDataUrl(link.replace('am=1.00&', '')).then(setPreview)
  }, [upi, s])

  async function saveUpi(e: FormEvent) {
    e.preventDefault()
    const v = upi.trim()
    if (v && !/^[\w.-]{2,}@[a-zA-Z][\w.-]*$/.test(v)) {
      toast('That does not look like a UPI ID (it looks like name@bank).', 'error')
      return
    }
    try {
      await saveSettings({ upi_id: v || null })
      toast('UPI ID saved')
      load()
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  async function uploadQr(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      const ext = (file.name.split('.').pop() || 'png').toLowerCase()
      const path = `upi-qr-${Date.now()}.${ext}`
      const up = await supabase.storage.from('app-files').upload(path, file, { contentType: file.type })
      if (up.error) throw new Error(up.error.message)
      if (s.upi_qr_path) await supabase.storage.from('app-files').remove([s.upi_qr_path])
      await saveSettings({ upi_qr_path: path })
      toast('QR code saved')
      load()
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function removeQr() {
    if (!s.upi_qr_path || !window.confirm('Remove the uploaded QR code?')) return
    await supabase.storage.from('app-files').remove([s.upi_qr_path])
    await saveSettings({ upi_qr_path: null })
    toast('QR code removed')
    load()
  }

  return (
    <Section title="UPI payments">
      <div className="card stack">
        <p className="muted small" style={{ margin: 0 }}>
          Renters get a pay-by-UPI link and QR code on bills, reminders and the payment screen. With a UPI ID the QR code has the exact
          amount filled in. If you only upload your QR code image (from GPay, PhonePe, Paytm or your bank), renters type the amount
          themselves.
        </p>
        <form onSubmit={saveUpi} className="form-grid two">
          <label>
            UPI ID
            <input placeholder="yourname@okhdfcbank" value={upi} onChange={(e) => setUpi(e.target.value)} />
          </label>
          <div style={{ alignSelf: 'end' }}>
            <button>
              <Icon name="check" size={16} /> Save UPI ID
            </button>
          </div>
        </form>
        <div className="row wrap" style={{ gap: 16, alignItems: 'flex-start' }}>
          {preview && (
            <figure style={{ margin: 0, textAlign: 'center' }}>
              <img src={preview} alt="QR made from your UPI ID" width={140} height={140} style={{ borderRadius: 12, border: '1px solid var(--border)' }} />
              <figcaption className="muted small">Made from UPI ID</figcaption>
            </figure>
          )}
          {uploaded && (
            <figure style={{ margin: 0, textAlign: 'center' }}>
              <img src={uploaded} alt="Your uploaded UPI QR code" width={140} height={140} style={{ borderRadius: 12, border: '1px solid var(--border)', objectFit: 'contain' }} />
              <figcaption className="muted small">Your QR image</figcaption>
            </figure>
          )}
          <div className="stack grow">
            <button type="button" className="secondary sm" style={{ width: 'fit-content' }} disabled={busy} onClick={() => fileInput.current?.click()}>
              <Icon name="qr" size={16} /> {busy ? 'Uploading…' : uploaded ? 'Replace QR image' : 'Upload your UPI QR image'}
            </button>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => uploadQr(e.target.files?.[0])} />
            {uploaded && (
              <button className="link sm" style={{ width: 'fit-content' }} onClick={removeQr}>
                <Icon name="trash" size={16} /> Remove QR image
              </button>
            )}
            <span className="muted small">Used when no UPI ID is set.</span>
          </div>
        </div>
      </div>
    </Section>
  )
}

interface OutboxStats {
  lastSent: string | null
  notSetUp: boolean
  failed: number
}

/** Asks the send-messages function which senders have their secrets set (never the values). */
async function senderStatus(): Promise<{ email: boolean; whatsapp: boolean } | null> {
  const { data, error } = await supabase.functions.invoke('send-messages', { body: { check: true } })
  return error ? null : (data as { email: boolean; whatsapp: boolean })
}

/** Switches for the automatic reminder (on the 5th) and receipt emails. */
export function AutoMessageSettings() {
  const [s, setS] = useState<Settings>({})
  const [stats, setStats] = useState<OutboxStats | null>(null)
  const [ready, setReady] = useState<{ email: boolean; whatsapp: boolean } | null>(null)

  const load = useCallback(async () => {
    setS(await loadSettings())
    const [sent, failed] = await Promise.all([
      supabase.from('renter_messages').select('sent_at').eq('channel', 'email').eq('status', 'sent').order('sent_at', { ascending: false }).limit(1),
      supabase
        .from('renter_messages')
        .select('error')
        .eq('channel', 'email')
        .eq('status', 'failed')
        .gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString()),
    ])
    const errs = ((failed.data ?? []) as { error: string | null }[]).map((f) => f.error ?? '')
    setStats({
      lastSent: (sent.data?.[0] as { sent_at: string } | undefined)?.sent_at ?? null,
      notSetUp: errs.some((e) => e.includes('not set up')),
      failed: errs.length,
    })
  }, [])

  useEffect(() => {
    load()
    senderStatus().then(setReady)
  }, [load])

  const set = async (key: string, value: string) => {
    try {
      await saveSettings({ [key]: value })
      setS((x) => ({ ...x, [key]: value }))
      toast('Saved')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  const reminders = (s.auto_reminder_enabled ?? 'false') === 'true'
  const receipts = (s.auto_receipt_enabled ?? 'false') === 'true'
  const day = Number(s.auto_reminder_day || 5)
  const auto = s.whatsapp_mode === 'automatic'

  const setMode = (mode: 'manual' | 'automatic') => {
    if (mode === 'automatic' && ready && !ready.whatsapp) {
      toast('Automatic WhatsApp is not set up yet: see README, "Automatic WhatsApp".', 'error')
      return
    }
    set('whatsapp_mode', mode)
  }

  return (
    <Section title="Reminders and receipts">
      <div className="card stack">
        <div className="tabs" style={{ width: 'fit-content' }}>
          <button aria-pressed={!auto} className={!auto ? 'tab active' : 'tab'} onClick={() => setMode('manual')}>
            One-tap WhatsApp (free)
          </button>
          <button aria-pressed={auto} className={auto ? 'tab active' : 'tab'} onClick={() => setMode('automatic')}>
            Automatic WhatsApp
          </button>
        </div>
        {auto ? (
          <p className="muted small" style={{ margin: 0 }}>
            Reminders (with your UPI QR code) go out by themselves on the reminder day at 8 PM to every renter who has not paid, and the
            receipt PDF goes out as soon as a payment is saved. Sent from your WhatsApp Business number through Meta (about ₹0.12 per
            message). Every message is kept in the renter's message history.
          </p>
        ) : (
          <p className="muted small" style={{ margin: 0 }}>
            Reminders and receipts go to the renter's WhatsApp from your own phone: the app opens WhatsApp with the message (amount, UPI pay
            link, receipt PDF) ready and you tap Send. On the reminder day, Bills shows a "Send WhatsApp reminders" button that goes
            through everyone who has not paid. Every message is kept in the renter's message history.
          </p>
        )}
        {ready && !ready.whatsapp && (
          <p className="muted small" style={{ margin: 0 }}>
            Automatic WhatsApp needs a one-time setup with Meta (WhatsApp Business account, a spare number and two approved message
            templates). The steps are in the README under "Automatic WhatsApp"; once done, pick it here.
          </p>
        )}
        {auto && ready && !ready.whatsapp && (
          <p className="hint amber" style={{ margin: 0 }}>
            <Icon name="alert" size={18} />
            <span>Automatic WhatsApp is switched on, but its Meta keys are missing in Supabase, so nothing is going out.</span>
          </p>
        )}
        <label style={{ maxWidth: 320 }}>
          Rent reminder day
          <select value={day} onChange={(e) => set('auto_reminder_day', e.target.value)}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {ordinal(d)} of every month
              </option>
            ))}
          </select>
        </label>
        <details className="plain">
          <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
            Also send by email automatically (optional)
          </summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <label className={`toggle ${reminders ? 'on' : ''}`} style={{ width: 'fit-content' }}>
              <input type="checkbox" checked={reminders} onChange={(e) => set('auto_reminder_enabled', String(e.target.checked))} />
              <Icon name="bell" size={16} /> Email unpaid renters a reminder on the {ordinal(day)} at 8 PM
            </label>
            <label className={`toggle ${receipts ? 'on' : ''}`} style={{ width: 'fit-content' }}>
              <input type="checkbox" checked={receipts} onChange={(e) => set('auto_receipt_enabled', String(e.target.checked))} />
              <Icon name="receipt" size={16} /> Email the receipt as soon as a payment is saved
            </label>
            <p className="muted small" style={{ margin: 0 }}>
              Free from your Gmail, only to renters with an email address. Needs the Gmail app password added in Supabase once (README,
              "Automatic emails").
            </p>
            {(reminders || receipts) && (ready ? !ready.email : stats?.notSetUp) && (
              <p className="hint amber" style={{ margin: 0 }}>
                <Icon name="alert" size={18} />
                <span>Email sending is not set up yet, so these emails are not going out.</span>
              </p>
            )}
            {stats?.lastSent && (
              <p className="muted small" style={{ margin: 0 }}>
                Last email sent {new Date(stats.lastSent).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.
              </p>
            )}
          </div>
        </details>
      </div>
    </Section>
  )
}
