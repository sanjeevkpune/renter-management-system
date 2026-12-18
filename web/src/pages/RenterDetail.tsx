import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { Avatar, EmptyState, PageHeader, Section, Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
import { DocumentsSection, MessagesSection, SettlementCard } from '../components/RenterSections'
import { MOBILE_ERROR, MODE_LABEL, PURPOSE_LABEL, cleanMobile, inr, monthName, showDate, text, today } from '../lib/format'
import { supabase, type ReceiptDetails, type Renter, type RenterDocument, type RenterMessage, type Settlement, type Tenancy } from '../lib/supabase'

interface TenancyRow extends Tenancy {
  flats: { label: string; building_id: string; buildings: { name: string } }
}

export default function RenterDetail() {
  const { id } = useParams()
  const [renter, setRenter] = useState<Renter | null>(null)
  const [tenancies, setTenancies] = useState<TenancyRow[]>([])
  const [payments, setPayments] = useState<ReceiptDetails[]>([])
  const [docs, setDocs] = useState<RenterDocument[]>([])
  const [messages, setMessages] = useState<RenterMessage[]>([])
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [form, setForm] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [r, t, d, m, st] = await Promise.all([
      supabase.from('renters').select('*').eq('id', id!).single(),
      supabase.from('tenancies').select('*, flats(label, building_id, buildings(name))').eq('renter_id', id!).order('start_date', { ascending: false }),
      supabase.from('renter_documents').select('*').eq('renter_id', id!).order('created_at', { ascending: false }),
      supabase.from('renter_messages').select('*').eq('renter_id', id!).order('created_at', { ascending: false }).limit(200),
      supabase.from('tenancy_settlement').select('*').eq('renter_id', id!).order('start_date', { ascending: false }),
    ])
    setDocs((d.data as RenterDocument[]) ?? [])
    setMessages((m.data as RenterMessage[]) ?? [])
    setSettlements((st.data as Settlement[]) ?? [])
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

  const loadDocs = useCallback(async () => {
    const d = await supabase.from('renter_documents').select('*').eq('renter_id', id!).order('created_at', { ascending: false })
    setDocs((d.data as RenterDocument[]) ?? [])
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  async function save(e: FormEvent) {
    e.preventDefault()
    for (const k of ['phone', 'whatsapp']) {
      if (cleanMobile(form[k] ?? '') == null) {
        setError(`${k === 'phone' ? 'Mobile' : 'WhatsApp'} number: ${MOBILE_ERROR}`)
        return
      }
    }
    const patch = Object.fromEntries(
      Object.entries(form).map(([k, v]) => [k, k === 'full_name' ? v.trim() : k === 'phone' || k === 'whatsapp' ? cleanMobile(v) || null : text(v)]),
    )
    const { error } = await supabase.from('renters').update(patch).eq('id', id!)
    setError(error?.message ?? null)
    setSaved(!error)
    if (!error) toast('Details saved')
  }

  if (!renter) return error ? <p className="error">{error}</p> : <Skeleton rows={4} />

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

  const now = tenancies[0] && !tenancies[0].end_date ? tenancies[0] : null
  const credit = Number(settlements.find((s) => s.tenancy_id === now?.id)?.bills_credit ?? 0)
  const totalPaid = payments.reduce((sum, p) => sum + (p.purpose === 'advance_refund' ? -1 : 1) * Number(p.amount), 0)

  return (
    <div className="narrow-page" style={{ maxWidth: 820 }}>
      <PageHeader back={{ to: '/renters', label: 'Renters' }} />
      <section className="hero">
        <div className="row" style={{ gap: 16 }}>
          <Avatar name={renter.full_name} size={64} />
          <div className="grow">
            <h1 className="ellipsis">{renter.full_name}</h1>
            <div className="eyebrow">
              {now
                ? `${now.flats.buildings.name} · Flat ${now.flats.label} · ${now.start_date > today() ? 'moves in on' : 'since'} ${showDate(now.start_date)}`
                : tenancies[0]?.end_date
                  ? `Moved out of ${tenancies[0].flats.buildings.name} · Flat ${tenancies[0].flats.label} on ${showDate(tenancies[0].end_date)}`
                  : 'Not living in a flat now'}
            </div>
          </div>
        </div>
        <div className="hero-split" style={{ marginTop: 18 }}>
          {now && (
            <div>
              <span className="label small" style={{ opacity: 0.8 }}>Rent</span>
              <strong className="num">{inr(now.monthly_rent)}</strong>
            </div>
          )}
          {now && (
            <div>
              <span className="label small" style={{ opacity: 0.8 }}>Advance</span>
              <strong className="num">{inr(now.advance_amount)}</strong>
            </div>
          )}
          <div>
            <span className="label small" style={{ opacity: 0.8 }}>Paid to date</span>
            <strong className="num">{inr(totalPaid)}</strong>
          </div>
          {credit >= 0.5 && (
            <div>
              <span className="label small" style={{ opacity: 0.8 }}>Paid extra (goes to next bill)</span>
              <strong className="num">{inr(credit)}</strong>
            </div>
          )}
        </div>
        {now && (
          <div style={{ marginTop: 16 }}>
            <Link className="button glass" style={{ background: 'rgba(255,255,255,0.18)' }} to={`/payments/new?tenancy=${now.id}`}>
              <Icon name="plus" size={16} /> Record advance / other payment
            </Link>
          </div>
        )}
      </section>
      {error && <p className="error" style={{ marginTop: 12 }}>{error}</p>}

      {!now && settlements.length > 0 && (
        <Section title="Settlement">
          <div className="stack">
            {settlements
              .filter((s) => s.end_date)
              .map((s) => (
                <SettlementCard
                  key={s.tenancy_id}
                  s={s}
                  renterName={renter!.full_name}
                  phone={renter!.whatsapp || renter!.phone}
                  onChange={load}
                />
              ))}
          </div>
        </Section>
      )}

      <Section title={now ? 'Payments' : 'Payment and settlement history'}>
        {payments.length === 0 ? (
          <EmptyState icon="receipt" title="No payments yet" />
        ) : (
          <div className="card list-card">
            {payments.map((p) => (
              <Link key={p.id} className="list-row" to={`/receipts/${p.id}`}>
                <span className={`stat-icon ${p.purpose === 'advance_refund' ? 'tone-red' : 'tone-green'}`} style={{ margin: 0 }}>
                  <Icon name={p.purpose === 'advance_refund' ? 'trendDown' : 'check'} size={18} />
                </span>
                <div className="grow">
                  <div className="title">{p.purpose === 'bill' ? monthName(p.billing_month) : PURPOSE_LABEL[p.purpose]}</div>
                  <div className="sub">
                    {showDate(p.paid_on)} · {MODE_LABEL[p.mode]} · {p.receipt_no}
                  </div>
                </div>
                <div className="end">
                  <strong className={`num ${p.purpose === 'advance_refund' ? 'amount-neg' : ''}`}>
                    {p.purpose === 'advance_refund' ? '−' : ''}
                    {inr(p.amount)}
                  </strong>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Section>

      <DocumentsSection renterId={renter.id} docs={docs} onChange={loadDocs} />

      <MessagesSection messages={messages} />

      <Section title="Stays">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Flat</th>
                <th>From</th>
                <th>To</th>
                <th className="num">Rent</th>
                <th className="num">Advance</th>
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
                  <td>{t.end_date ? showDate(t.end_date) : <span className="badge green">Now</span>}</td>
                  <td className="num">{inr(t.monthly_rent)}</td>
                  <td className="num">{inr(t.advance_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Contact details">
        <form onSubmit={save} className="card form-grid two">
          {field('full_name', 'Full name')}
          {field('phone', 'Mobile number', 'tel')}
          {field('whatsapp', 'WhatsApp number', 'tel')}
          {field('email', 'Email (for automatic reminders and receipts)', 'email')}
          {field('id_proof', 'ID proof number (e.g. Aadhaar last 4 digits)')}
          {field('notes', 'Notes')}
          <div className="span-2">
            <button>
              <Icon name="check" size={16} /> {saved ? 'Saved' : 'Save details'}
            </button>
          </div>
        </form>
      </Section>
    </div>
  )
}
