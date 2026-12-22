import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { Avatar, PageHeader, Skeleton } from '../components/ui'
import { MODE_LABEL, PURPOSE_LABEL, inr, monthName, text, today } from '../lib/format'
import { loadSettings, supabase, type PaymentMode, type PaymentPurpose } from '../lib/supabase'
import { paymentQr } from '../lib/upi'
import { removePhoto, uploadPhoto } from '../lib/photos'
import { t as tr, uiMonth } from '../lib/prefs'

interface TenancyInfo {
  id: string
  advance_amount: number
  renters: { full_name: string }
  flats: { label: string; buildings: { name: string } }
}
interface BillInfo {
  id: string
  billing_month: string
  total_amount: number
  paid_amount: number
  balance: number
  /** Overpaid money carried from earlier bills (after the 18 Dec 2026 migration). */
  credit_applied?: number
}

export default function RecordPayment() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const tenancyId = params.get('tenancy')!
  const billId = params.get('bill')
  const [t, setT] = useState<TenancyInfo | null>(null)
  const [bill, setBill] = useState<BillInfo | null>(null)
  const [purpose, setPurpose] = useState<PaymentPurpose>(billId ? 'bill' : ((params.get('purpose') as PaymentPurpose | null) ?? 'advance'))
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<PaymentMode>('upi')
  const [paidOn, setPaidOn] = useState(today())
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [upiId, setUpiId] = useState<string | null>(null)
  const [proof, setProof] = useState<File | null>(null)

  useEffect(() => {
    supabase
      .from('tenancies')
      .select('id, advance_amount, renters(full_name), flats(label, buildings(name))')
      .eq('id', tenancyId)
      .single()
      .then(({ data, error }) => {
        const info = data as unknown as TenancyInfo
        setT(info)
        setError(error?.message ?? null)
        if (!billId && info) setAmount(params.get('amount') ?? String(info.advance_amount || ''))
      })
    if (billId) {
      supabase
        .from('bill_balances')
        .select('*')
        .eq('id', billId)
        .single()
        .then(({ data }) => {
          setBill(data as BillInfo)
          if (data) setAmount(String(Math.max(Number((data as BillInfo).balance), 0)))
        })
    }
  }, [tenancyId, billId, params])

  // QR code the renter can scan right now to pay this amount by UPI.
  useEffect(() => {
    const amt = Number(amount)
    if (mode !== 'upi' || purpose === 'advance_refund' || !amt) {
      setQr(null)
      return
    }
    let live = true
    loadSettings().then(async (s) => {
      setUpiId(s.upi_id)
      const qr = await paymentQr(s, amt, purpose === 'bill' && bill ? `Rent ${monthName(bill.billing_month)}` : 'Advance')
      if (live) setQr(qr?.data ?? null)
    })
    return () => {
      live = false
    }
  }, [amount, mode, purpose, bill])

  // Paying more than the bill: say so before saving (the extra is carried to the next bill).
  const extra = purpose === 'bill' && bill ? Number(amount || 0) - Math.max(Number(bill.balance), 0) : 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (extra >= 0.5 && !window.confirm(`This is ${inr(extra)} more than the ${inr(Math.max(Number(bill!.balance), 0))} still due on this bill. Save it anyway? The extra will count towards the next bill.`))
      return
    setBusy(true)
    setError(null)
    let proofPath: string | null = null
    if (proof) {
      try {
        proofPath = await uploadPhoto(`payments/${tenancyId}`, proof)
      } catch (err) {
        setBusy(false)
        setError('Could not save the screenshot: ' + (err as Error).message)
        return
      }
    }
    const { data, error } = await supabase
      .from('payments')
      .insert({
        tenancy_id: tenancyId,
        bill_id: purpose === 'bill' ? billId : null,
        purpose,
        amount: Number(amount),
        mode,
        paid_on: paidOn,
        reference: text(reference),
        notes: text(notes),
        proof_path: proofPath,
      })
      .select('id')
      .single()
    setBusy(false)
    if (error) {
      await removePhoto(proofPath)
      setError(error.message)
    }
    else navigate(`/receipts/${data.id}?new=1`, { replace: true })
  }

  if (!t) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={3} />

  return (
    <div className="narrow-page">
      <PageHeader back={{ to: '/bills', label: tr('Bills') }} title={tr('Record payment')} />
      <div className="card row" style={{ marginBottom: 14 }}>
        <Avatar name={t.renters.full_name} size={48} />
        <div className="grow">
          <strong>{t.renters.full_name}</strong>
          <div className="muted small">
            {tr('Flat')} {t.flats.label}, {t.flats.buildings.name}
          </div>
        </div>
        {bill && purpose === 'bill' && (
          <div style={{ textAlign: 'right' }}>
            <div className="muted small">{uiMonth(bill.billing_month)}</div>
            <strong className="num">{inr(Math.max(Number(bill.balance), 0))}</strong>
            <div className="muted small">{tr('of {x}', { x: inr(bill.total_amount) })}</div>
            {Number(bill.credit_applied ?? 0) >= 0.5 && (
              <div className="muted small">{inr(bill.credit_applied)} paid extra earlier</div>
            )}
          </div>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <form onSubmit={submit} className="card form-grid">
        <label>
          {tr('For')}
          <select value={purpose} onChange={(e) => setPurpose(e.target.value as PaymentPurpose)}>
            {billId && <option value="bill">{tr(PURPOSE_LABEL.bill)}</option>}
            <option value="advance">{tr(PURPOSE_LABEL.advance)}</option>
            <option value="advance_refund">{tr(PURPOSE_LABEL.advance_refund)}</option>
            <option value="other">{tr(PURPOSE_LABEL.other)}</option>
          </select>
        </label>
        <label>
          {tr('Amount (₹)')}
          <input
            required
            type="number"
            min="1"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            style={{ fontSize: '1.4rem', fontWeight: 750 }}
          />
        </label>
        {extra >= 0.5 && (
          <p className="hint amber">
            <Icon name="alert" size={18} />
            <span>
              {tr('This is {x} more than the bill. If that is right, the extra goes towards the next bill. If not, correct the amount.', { x: inr(extra) })}
            </span>
          </p>
        )}
        <div className="field" role="group" aria-label={tr('Paid by')}>
          <span className="field-label">{tr('Paid by')}</span>
          <div className="tabs pay-by" style={{ width: '100%' }}>
            {(['upi', 'cash', 'bank_transfer', 'cheque'] as const).map((m) => (
              <button type="button" key={m} aria-pressed={mode === m} className={mode === m ? 'tab active' : 'tab'} style={{ flex: '1 0 auto' }} onClick={() => setMode(m)}>
                {tr(MODE_LABEL[m])}
              </button>
            ))}
          </div>
        </div>
        <div className="form-grid two">
          <label>
            {tr('Date')}
            <input required type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </label>
          {mode !== 'cash' && (
            <label>
              {tr('Transaction / cheque no. (optional)')}
              <input value={reference} onChange={(e) => setReference(e.target.value)} />
            </label>
          )}
        </div>
        <label>
          {tr('Note (optional)')}
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {purpose !== 'advance_refund' && mode !== 'cash' && (
          <label className="photo-pick">
            <Icon name="upload" size={18} />
            <span className="grow">
              {proof ? proof.name : tr('Add payment screenshot (optional)')}
              <small className="muted">, {tr('the renter’s UPI or bank screenshot, kept as proof')}</small>
            </span>
            <input type="file" accept="image/*" hidden onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
          </label>
        )}
        {qr && (
          <div className="qr">
            <img src={qr} alt="UPI QR code" width={200} height={200} />
            <span className="muted small">
              {tr('The renter can scan this to pay {x}.', { x: inr(Number(amount)) })} {upiId ? `(${upiId}) ` : ''}
              {tr('Save only after the money reaches you.')}
            </span>
          </div>
        )}
        <button className="block" disabled={busy}>
          <Icon name="check" size={18} /> {tr(busy ? 'Saving…' : 'Save and make receipt')}
        </button>
      </form>
      <p className="muted small" style={{ marginTop: 12 }}>
        {tr('Wrong renter?')} <Link to="/bills">{tr('Go to bills')}</Link>
      </p>
    </div>
  )
}
