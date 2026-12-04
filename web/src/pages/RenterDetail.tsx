import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MODE_LABEL, PURPOSE_LABEL, inr, monthName, showDate, text } from '../lib/format'
import { supabase, type ReceiptDetails, type Renter, type Tenancy } from '../lib/supabase'

interface TenancyRow extends Tenancy {
  flats: { label: string; building_id: string; buildings: { name: string } }
}

export default function RenterDetail() {
  const { id } = useParams()
  const [renter, setRenter] = useState<Renter | null>(null)
  const [tenancies, setTenancies] = useState<TenancyRow[]>([])
  const [payments, setPayments] = useState<ReceiptDetails[]>([])
  const [form, setForm] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from('renters').select('*').eq('id', id!).single(),
      supabase.from('tenancies').select('*, flats(label, building_id, buildings(name))').eq('renter_id', id!).order('start_date', { ascending: false }),
    ])
    const ids = ((t.data as TenancyRow[]) ?? []).map((x) => x.id)
    const p = ids.length
      ? await supabase.from('receipt_details').select('*').in('tenancy_id', ids).order('paid_on', { ascending: false })
      : { data: [] }
    setPayments((p.data as ReceiptDetails[]) ?? [])
    const data = r.data as Renter
    setRenter(data)
    setTenancies((t.data as TenancyRow[]) ?? [])
    setError(r.error?.message ?? t.error?.message ?? null)
    if (data) {
      setForm({
        full_name: data.full_name,
        phone: data.phone ?? '',
        whatsapp: data.whatsapp ?? '',
        email: data.email ?? '',
        id_proof: data.id_proof ?? '',
        notes: data.notes ?? '',
      })
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  async function save(e: FormEvent) {
    e.preventDefault()
    const patch = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, k === 'full_name' ? v.trim() : text(v)]))
    const { error } = await supabase.from('renters').update(patch).eq('id', id!)
    setError(error?.message ?? null)
    setSaved(!error)
  }

  if (!renter) return <p className="muted">{error ?? 'Loading…'}</p>

  const field = (key: string, label: string, type = 'text') => (
    <label>
      {label}
      <input
        type={type}
        required={key === 'full_name'}
        value={form[key] ?? ''}
        onChange={(e) => {
          setSaved(false)
          setForm({ ...form, [key]: e.target.value })
        }}
      />
    </label>
  )

  return (
    <div className="narrow-page">
      <p>
        <Link to="/renters">← Renters</Link>
      </p>
      <h2>{renter.full_name}</h2>
      {error && <p className="error">{error}</p>}
      <form onSubmit={save}>
        {field('full_name', 'Full name')}
        {field('phone', 'Mobile number', 'tel')}
        {field('whatsapp', 'WhatsApp number', 'tel')}
        {field('email', 'Email', 'email')}
        {field('id_proof', 'ID proof (e.g. Aadhaar last 4 digits)')}
        {field('notes', 'Notes')}
        <button>{saved ? 'Saved ✓' : 'Save'}</button>
      </form>

      {tenancies[0] && !tenancies[0].end_date && (
        <p>
          <Link className="button" to={`/payments/new?tenancy=${tenancies[0].id}`}>
            Record advance / other payment
          </Link>
        </p>
      )}

      <h3>Stays</h3>
      <table>
        <thead>
          <tr>
            <th>Flat</th>
            <th>From</th>
            <th>To</th>
            <th>Rent</th>
            <th>Advance</th>
          </tr>
        </thead>
        <tbody>
          {tenancies.map((t) => (
            <tr key={t.id}>
              <td>
                <Link to={`/buildings/${t.flats.building_id}`}>
                  {t.flats.buildings.name}, {t.flats.label}
                </Link>
              </td>
              <td>{showDate(t.start_date)}</td>
              <td>{t.end_date ? showDate(t.end_date) : 'now'}</td>
              <td>{inr(t.monthly_rent)}</td>
              <td>{inr(t.advance_amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Payments</h3>
      {payments.length === 0 && <p className="muted">No payments recorded yet.</p>}
      <ul className="plain">
        {payments.map((p) => (
          <li key={p.id}>
            <Link to={`/receipts/${p.id}`}>{p.receipt_no}</Link> · {showDate(p.paid_on)} ·{' '}
            {p.purpose === 'bill' ? monthName(p.billing_month) : PURPOSE_LABEL[p.purpose]} · {MODE_LABEL[p.mode]} ·{' '}
            <strong>
              {p.purpose === 'advance_refund' ? '−' : ''}
              {inr(p.amount)}
            </strong>
          </li>
        ))}
      </ul>
    </div>
  )
}
