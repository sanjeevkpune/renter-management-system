import { useEffect, useState, type FormEvent } from 'react'
import { previousPage } from '../lib/backnav'
import { useNavigate, useParams } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { PageHeader, Skeleton } from '../components/ui'
import { MOBILE_ERROR, cleanMobile, num, text, today } from '../lib/format'
import { supabase, type FlatOverview, type Renter } from '../lib/supabase'

export default function MoveIn() {
  const { flatId } = useParams()
  const navigate = useNavigate()
  const [flat, setFlat] = useState<FlatOverview | null>(null)
  const [renters, setRenters] = useState<Renter[]>([])
  const [existing, setExisting] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [start, setStart] = useState(today())
  const [rent, setRent] = useState('')
  const [advance, setAdvance] = useState('')
  const [meter, setMeter] = useState('')
  const [dueDay, setDueDay] = useState('5')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      supabase.from('flat_overview').select('*').eq('id', flatId!).single(),
      supabase.from('renters').select('*').order('full_name'),
      supabase.from('flat_overview').select('renter_id').not('renter_id', 'is', null),
    ]).then(([f, r, living]) => {
      setFlat(f.data as FlatOverview)
      // Someone already living in another flat can't move in here as well.
      const busyIds = new Set(((living.data ?? []) as { renter_id: string }[]).map((x) => x.renter_id))
      setRenters(((r.data as Renter[]) ?? []).filter((x) => !busyIds.has(x.id)))
      setError(f.error?.message ?? null)
    })
  }, [flatId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const mobile = cleanMobile(phone)
    const wa = cleanMobile(whatsapp)
    if (!existing && (mobile == null || wa == null)) {
      setError(`${mobile == null ? 'Mobile' : 'WhatsApp'} number: ${MOBILE_ERROR}`)
      return
    }
    setError(null)
    setBusy(true)
    const { error } = await supabase.rpc('move_in', {
      p_flat_id: flatId,
      p_start_date: start,
      p_monthly_rent: Number(rent),
      p_advance_amount: num(advance) ?? 0,
      p_start_meter_reading: num(meter) ?? 0,
      p_due_day: Number(dueDay),
      p_renter_id: existing || null,
      p_renter_name: existing ? null : name,
      p_renter_phone: existing ? null : mobile || null,
      p_renter_whatsapp: existing ? null : wa || null,
      p_notes: text(notes),
    })
    setBusy(false)
    if (error) setError(error.message)
    else if (previousPage()?.startsWith(`/buildings/${flat!.building_id}`)) navigate(-1)
    else navigate(`/buildings/${flat!.building_id}`, { replace: true })
  }

  if (!flat) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={3} />

  return (
    <div className="narrow-page">
      <PageHeader
        back={{ to: `/buildings/${flat.building_id}`, label: flat.building_name }}
        title={`Move in to flat ${flat.label}`}
        subtitle={`Add the renter and the agreement for this flat in ${flat.building_name}`}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <form onSubmit={submit}>
        <fieldset>
          <legend>Renter</legend>
          {renters.length > 0 && (
            <label>
              Existing renter
              <select value={existing} onChange={(e) => setExisting(e.target.value)}>
                <option value="">New renter</option>
                {renters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name} {r.phone ? `(${r.phone})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!existing && (
            <>
              <label>
                Full name
                <input required value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Mobile number
                <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label>
                WhatsApp number (if different)
                <input type="tel" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
              </label>
            </>
          )}
        </fieldset>
        <fieldset>
          <legend>Agreement</legend>
          <div className="form-grid two">
          <label>
            Move-in date
            <input required type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Monthly rent (₹)
            <input required type="number" min="0" step="1" inputMode="numeric" value={rent} onChange={(e) => setRent(e.target.value)} />
          </label>
          <label>
            Advance (₹, leave empty if none)
            <input type="number" min="0" step="1" inputMode="numeric" value={advance} onChange={(e) => setAdvance(e.target.value)} />
          </label>
          <label>
            Electricity meter reading at move-in
            <input type="number" min="0" step="0.01" inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} />
          </label>
          <label>
            Rent due by day of month
            <input required type="number" min="1" max="28" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
          </label>
          </div>
          <label>
            Notes
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </fieldset>
        <p className="muted small">After moving in, record the advance from the renter's page to get a receipt.</p>
        <button className="block" disabled={busy}>
          <Icon name="doorIn" size={18} /> {busy ? 'Saving…' : 'Move in'}
        </button>
      </form>
    </div>
  )
}
