import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MODE_LABEL, PURPOSE_LABEL, inr, monthName, rupeesInWords, showDate } from '../lib/format'
import { downloadReceipt, receiptTitle, shareReceipt } from '../lib/receipt'
import { loadSettings, supabase, type ReceiptDetails, type Settings } from '../lib/supabase'

export default function Receipt() {
  const { id } = useParams()
  const [r, setR] = useState<ReceiptDetails | null>(null)
  const [settings, setSettings] = useState<Settings>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('receipt_details')
      .select('*')
      .eq('id', id!)
      .single()
      .then(({ data, error }) => {
        setR(data as ReceiptDetails)
        setError(error?.message ?? null)
      })
    loadSettings().then(setSettings)
  }, [id])

  if (!r) return <p className="muted">{error ?? 'Loading…'}</p>

  const share = async () => {
    try {
      await shareReceipt(r, settings)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    }
  }

  return (
    <div className="narrow-page">
      <p>
        <Link to={`/bills?month=${(r.billing_month ?? r.paid_on).slice(0, 7)}`}>← Bills</Link>
      </p>
      <div className="card receipt">
        <h2>{receiptTitle(r)}</h2>
        <p className="muted">
          {r.receipt_no} · {showDate(r.paid_on)}
        </p>
        <p className="big">{inr(r.amount)}</p>
        <p className="muted small">{rupeesInWords(Number(r.amount))}</p>
        <dl>
          <dt>{r.purpose === 'advance_refund' ? 'Paid to' : 'From'}</dt>
          <dd>{r.renter_name}</dd>
          <dt>Flat</dt>
          <dd>
            {r.flat_label}, {r.building_name}
          </dd>
          <dt>For</dt>
          <dd>{r.purpose === 'bill' ? `Rent & electricity, ${monthName(r.billing_month)}` : PURPOSE_LABEL[r.purpose]}</dd>
          <dt>Mode</dt>
          <dd>
            {MODE_LABEL[r.mode]}
            {r.reference ? ` · ${r.reference}` : ''}
          </dd>
          {r.purpose === 'bill' && (
            <>
              <dt>Bill</dt>
              <dd>
                {inr(r.bill_total)} · paid so far {inr(r.bill_paid)}
              </dd>
            </>
          )}
          {r.recorded_by_name && (
            <>
              <dt>Recorded by</dt>
              <dd>{r.recorded_by_name}</dd>
            </>
          )}
        </dl>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions stack">
        <button onClick={share}>Send receipt (WhatsApp)</button>
        <button className="secondary" onClick={() => downloadReceipt(r, settings)}>
          Download PDF
        </button>
      </div>
      {!settings.owner_name && (
        <p className="muted small">
          Tip: add your name, address and UPI ID in <Link to="/settings">Settings</Link> so they print on receipts.
        </p>
      )}
    </div>
  )
}
