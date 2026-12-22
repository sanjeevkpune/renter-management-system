import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { PageHeader, Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
import { CHANNEL_LABEL, STATUS_LABEL, logMessage, queueEmail, when } from '../lib/messages'
import { MODE_LABEL, PURPOSE_LABEL, inr, monthName, rupeesInWords, showDate, text } from '../lib/format'
import { downloadReceipt, receiptMessage, receiptTitle, shareReceipt } from '../lib/receipt'
import { openPhoto, removePhoto } from '../lib/photos'
import { t } from '../lib/prefs'
import { loadSettings, supabase, type PaymentMode, type ReceiptDetails, type RenterMessage, type Settings } from '../lib/supabase'

export default function Receipt() {
  const { id } = useParams()
  const [r, setR] = useState<ReceiptDetails | null>(null)
  const [settings, setSettings] = useState<Settings>({})
  const [error, setError] = useState<string | null>(null)
  const [params] = useSearchParams()
  const isNew = params.get('new') === '1'
  const [renter, setRenter] = useState<{ id: string; email: string | null } | null>(null)
  const [sent, setSent] = useState<RenterMessage[]>([])
  const [proof, setProof] = useState<string | null>(null)
  const [fixing, setFixing] = useState(false)
  const [reload, setReload] = useState(0)
  const navigate = useNavigate()

  const loadMessages = useCallback(async () => {
    const m = await supabase.from('renter_messages').select('*').eq('payment_id', id!).order('created_at', { ascending: false })
    setSent((m.data as RenterMessage[]) ?? [])
    return (m.data as RenterMessage[]) ?? []
  }, [id])

  // A new receipt is emailed by the server within a few seconds: watch it go out.
  useEffect(() => {
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      const list = await loadMessages()
      if (list.some((m) => m.status === 'queued' || m.status === 'sending') && ++tries < 10) timer = setTimeout(tick, 2500)
    }
    tick()
    return () => clearTimeout(timer)
  }, [loadMessages])

  useEffect(() => {
    supabase
      .from('receipt_details')
      .select('*')
      .eq('id', id!)
      .single()
      .then(({ data, error }) => {
        setR(data as ReceiptDetails)
        setError(error?.message ?? null)
        if (data)
          supabase
            .from('tenancies')
            .select('renters(id, email)')
            .eq('id', (data as ReceiptDetails).tenancy_id)
            .single()
            .then(({ data: t }) => setRenter(((t as unknown as { renters: { id: string; email: string | null } } | null)?.renters) ?? null))
      })
    supabase
      .from('payments')
      .select('proof_path')
      .eq('id', id!)
      .single()
      .then(({ data }) => setProof((data as { proof_path: string | null } | null)?.proof_path ?? null))
    loadSettings().then(setSettings)
  }, [id, reload])

  if (!r) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={3} />

  const share = async () => {
    try {
      await shareReceipt(r, settings)
      if (renter)
        await logMessage({ renter_id: renter.id, tenancy_id: r.tenancy_id, bill_id: r.bill_id, payment_id: r.id, kind: 'receipt', channel: 'share', body: receiptMessage(r) })
      loadMessages()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    }
  }

  const email = async () => {
    if (!renter?.email) return
    try {
      await queueEmail({ renter_id: renter.id, tenancy_id: r.tenancy_id, to_address: renter.email.trim(), kind: 'receipt', bill_id: r.bill_id, payment_id: r.id })
      toast(`Sending to ${renter.email}`)
      setTimeout(loadMessages, 3000)
      loadMessages()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  // Delete a payment recorded by mistake. Its receipt number is not reused.
  const remove = async () => {
    if (!window.confirm(`Delete this payment of ${inr(r.amount)} (receipt ${r.receipt_no})? The bill goes back to unpaid for this amount. This cannot be undone.`))
      return
    const { error } = await supabase.from('payments').delete().eq('id', r.id)
    if (error) return setError(error.message)
    await removePhoto(proof)
    toast(`Payment ${r.receipt_no} deleted`)
    navigate(r.billing_month ? `/bills?month=${r.billing_month.slice(0, 7)}` : `/bills`, { replace: true })
  }

  const emailed = sent.find((m) => m.auto) ?? sent.find((m) => m.channel === 'email')

  return (
    <div className="narrow-page" style={{ maxWidth: 520 }}>
      <PageHeader back={{ to: `/bills?month=${(r.billing_month ?? r.paid_on).slice(0, 7)}`, label: t('Bills') }} />
      {isNew && (
        <p className={`hint ${emailed?.status === 'failed' ? 'amber' : ''}`} style={{ marginBottom: 14 }}>
          <Icon name={emailed?.status === 'sent' ? 'check' : 'mail'} size={18} />
          <span>
            {t('Payment saved and receipt {n} made.', { n: r.receipt_no })}{' '}
            {!emailed
              ? t('Tap "Send receipt (WhatsApp)" below to send it to the renter.')
              : emailed.status === 'sent'
                ? `Sent to ${emailed.to_address} on ${emailed.channel === 'whatsapp' ? 'WhatsApp' : 'email'} automatically.`
                : emailed.status === 'failed'
                  ? `The automatic ${emailed.channel === 'whatsapp' ? 'WhatsApp' : 'email'} did not go out: ${emailed.error ?? 'unknown error'}. Send it by hand below.`
                  : emailed.status === 'skipped'
                    ? `Automatic message skipped: ${emailed.error ?? ''}`
                    : `Sending it to ${emailed.to_address} on ${emailed.channel === 'whatsapp' ? 'WhatsApp' : 'email'}…`}
          </span>
        </p>
      )}
      <div className="card receipt">
        <div className="receipt-head">
          <h2>
            <Icon name="check" size={20} /> {receiptTitle(r)}
          </h2>
          <p className="big num">{inr(r.amount)}</p>
          <p className="words">{rupeesInWords(Number(r.amount))}</p>
          <div className="receipt-no">
            <span>{r.receipt_no}</span>
            <span>{showDate(r.paid_on)}</span>
          </div>
        </div>
        <div className="receipt-body">
          <dl>
            <dt>{t(r.purpose === 'advance_refund' ? 'Paid to' : 'From')}</dt>
            <dd>{r.renter_name}</dd>
            <dt>{t('Flat')}</dt>
            <dd>
              {r.flat_label}, {r.building_name}
            </dd>
            <dt>{t('For')}</dt>
            <dd>{r.purpose === 'bill' ? `Rent & electricity, ${monthName(r.billing_month)}` : PURPOSE_LABEL[r.purpose]}</dd>
            <dt>{t('Mode')}</dt>
            <dd>
              {MODE_LABEL[r.mode]}
              {r.reference ? `, ${r.reference}` : ''}
            </dd>
            {r.purpose === 'bill' && (
              <>
                <dt>{t('Bill')}</dt>
                <dd>
                  {inr(r.bill_total)}, paid so far {inr(r.bill_paid)}
                </dd>
              </>
            )}
            {r.recorded_by_name && (
              <>
                <dt>{t('Recorded by')}</dt>
                <dd>{r.recorded_by_name}</dd>
              </>
            )}
          </dl>
        </div>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="actions stack">
        <button className="whatsapp" onClick={share}>
          <Icon name="share" size={18} /> {t('Send receipt (WhatsApp)')}
        </button>
        {renter?.email && (
          <button className="secondary" onClick={email}>
            <Icon name="mail" size={18} /> {emailed ? 'Email receipt again' : 'Email receipt'}
          </button>
        )}
        <button className="secondary" onClick={() => downloadReceipt(r, settings)}>
          <Icon name="download" size={18} /> {t('Download PDF')}
        </button>
        {proof && (
          <button className="link" onClick={() => openPhoto(proof).catch((e: Error) => setError(e.message))}>
            <Icon name="eye" size={18} /> {t('See payment screenshot')}
          </button>
        )}
        {!fixing && (
          <div className="row wrap" style={{ justifyContent: 'center', gap: 8 }}>
            <button className="link sm" onClick={() => setFixing(true)}>
              <Icon name="edit" size={16} /> {t('Correct this payment')}
            </button>
            <button className="link sm danger-text" onClick={remove}>
              <Icon name="trash" size={16} /> {t('Delete payment')}
            </button>
          </div>
        )}
      </div>
      {fixing && (
        <FixPayment
          r={r}
          onDone={(changed) => {
            setFixing(false)
            if (changed) {
              toast('Payment corrected. Send the receipt again so the renter has the right one.')
              setReload((n) => n + 1)
            }
          }}
        />
      )}
      {sent.length > 0 && (
        <div className="card list-card" style={{ marginTop: 14 }}>
          {sent.map((m) => (
            <div key={m.id} className="list-row">
              <Icon name={m.channel === 'email' ? 'mail' : 'send'} size={18} />
              <div className="grow">
                <div className="title">
                  {CHANNEL_LABEL[m.channel]}
                  {m.auto ? ' (automatic)' : ''}
                </div>
                <div className="sub">
                  {m.to_address ? `${m.to_address}, ` : ''}
                  {when(m.sent_at ?? m.created_at)}
                  {m.error ? `, ${m.error}` : ''}
                </div>
              </div>
              <span className={`badge ${m.status === 'sent' ? 'green' : m.status === 'failed' ? 'red' : m.status === 'skipped' ? '' : 'amber'}`}>
                {STATUS_LABEL[m.status]}
              </span>
            </div>
          ))}
        </div>
      )}
      {!settings.owner_name && (
        <p className="hint" style={{ marginTop: 14 }}>
          <Icon name="sparkle" size={18} />
          <span>
            Add your name, address and UPI ID in <Link to="/settings">Settings</Link> so they print on receipts.
          </span>
        </p>
      )}
    </div>
  )
}

/** Correct a payment typed wrongly: amount, mode, date, reference, note. */
function FixPayment({ r, onDone }: { r: ReceiptDetails; onDone: (changed: boolean) => void }) {
  const [amount, setAmount] = useState(String(r.amount))
  const [mode, setMode] = useState<PaymentMode>(r.mode)
  const [paidOn, setPaidOn] = useState(r.paid_on)
  const [reference, setReference] = useState(r.reference ?? '')
  const [notes, setNotes] = useState(r.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase
      .from('payments')
      .update({ amount: Number(amount), mode, paid_on: paidOn, reference: text(reference), notes: text(notes) })
      .eq('id', r.id)
    setBusy(false)
    if (error) setError(error.message)
    else onDone(true)
  }

  return (
    <form onSubmit={save} className="card form-grid" style={{ marginTop: 14 }}>
      <strong>{t('Correct this payment')}</strong>
      <div className="form-grid two">
        <label>
          {t('Amount (₹)')}
          <input required type="number" min="1" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          {t('Date')}
          <input required type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
      </div>
      <div className="field" role="group" aria-label={t('Paid by')}>
        <span className="field-label">{t('Paid by')}</span>
        <div className="tabs pay-by" style={{ width: '100%' }}>
          {(['upi', 'cash', 'bank_transfer', 'cheque'] as const).map((m) => (
            <button type="button" key={m} aria-pressed={mode === m} className={mode === m ? 'tab active' : 'tab'} style={{ flex: '1 0 auto' }} onClick={() => setMode(m)}>
              {t(MODE_LABEL[m])}
            </button>
          ))}
        </div>
      </div>
      <div className="form-grid two">
        <label>
          {t('Transaction / cheque no. (optional)')}
          <input value={reference} onChange={(e) => setReference(e.target.value)} />
        </label>
        <label>
          {t('Note (optional)')}
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <p className="muted small">The receipt number stays the same. If the date moves to another financial year, the number is not changed.</p>
      {error && <ErrorNote className="small">{error}</ErrorNote>}
      <div className="actions">
        <button disabled={busy}>
          <Icon name="check" size={16} /> {busy ? t('Saving…') : t('Save correction')}
        </button>
        <button type="button" className="secondary" onClick={() => onDone(false)}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  )
}
