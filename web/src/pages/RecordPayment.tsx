import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { MODE_LABEL, PURPOSE_LABEL, inr, monthName, text, today } from '../lib/format'
import { loadSettings, supabase, type PaymentMode, type PaymentPurpose } from '../lib/supabase'
import { upiLink, upiQrDataUrl } from '../lib/upi'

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
  balance: number
}

export default function RecordPayment() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const tenancyId = params.get('tenancy')!
  const billId = params.get('bill')
  const [t, setT] = useState<TenancyInfo | null>(null)
  const [bill, setBill] = useState<BillInfo | null>(null)
  const [purpose, setPurpose] = useState<PaymentPurpose>(billId ? 'bill' : 'advance')
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<PaymentMode>('upi')
  const [paidOn, setPaidOn] = useState(today())
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [upiId, setUpiId] = useState<string | null>(null)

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
        if (!billId && info) setAmount(String(info.advance_amount || ''))
      })
    if (billId) {
      supabase
        .from('bill_balances')
        .select('id, billing_month, total_amount, balance')
        .eq('id', billId)
        .single()
        .then(({ data }) => {
          setBill(data as BillInfo)
          if (data) setAmount(String((data as BillInfo).balance))
        })
    }
  }, [tenancyId, billId])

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
      const link = upiLink(s, amt, purpose === 'bill' && bill ? `Rent ${monthName(bill.billing_month)}` : 'Advance')
      const data = link ? await upiQrDataUrl(link) : null
      if (live) setQr(data)
    })
    return () => {
      live = false
    }
  }, [amount, mode, purpose, bill])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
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
      })
      .select('id')
      .single()
    setBusy(false)
    if (error) setError(error.message)
    else navigate(`/receipts/${data.id}`, { replace: true })
  }

  if (!t) return <p className="muted">{error ?? 'Loading…'}</p>

  return (
    <div className="narrow-page">
      <p>
        <button className="link" onClick={() => navigate(-1)}>
          ← Back
        </button>
      </p>
      <h2>Record payment</h2>
      <p>
        <strong>{t.renters.full_name}</strong> · {t.flats.buildings.name}, flat {t.flats.label}
      </p>
      {bill && purpose === 'bill' && (
        <p className="muted">
          Bill for {monthName(bill.billing_month)}: {inr(bill.total_amount)}, balance {inr(bill.balance)}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <form onSubmit={submit}>
        <label>
          For
          <select value={purpose} onChange={(e) => setPurpose(e.target.value as PaymentPurpose)}>
            {billId && <option value="bill">{PURPOSE_LABEL.bill}</option>}
            <option value="advance">{PURPOSE_LABEL.advance}</option>
            <option value="advance_refund">{PURPOSE_LABEL.advance_refund}</option>
            <option value="other">{PURPOSE_LABEL.other}</option>
          </select>
        </label>
        <label>
          Amount (₹)
          <input required type="number" min="1" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          Paid by
          <select value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
            {(['upi', 'cash', 'bank_transfer', 'cheque'] as const).map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date
          <input required type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        {mode !== 'cash' && (
          <label>
            Transaction / cheque number (optional)
            <input value={reference} onChange={(e) => setReference(e.target.value)} />
          </label>
        )}
        <label>
          Note (optional)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {qr && (
          <div className="qr">
            <img src={qr} alt="UPI QR code" width={200} height={200} />
            <span className="muted small">
              Renter can scan to pay {inr(Number(amount))} to {upiId}. Save after the money arrives.
            </span>
          </div>
        )}
        <button disabled={busy}>{busy ? 'Saving…' : 'Save and make receipt'}</button>
      </form>
      <p className="muted small">
        Wrong renter? <Link to="/bills">Go to bills</Link>
      </p>
    </div>
  )
}
