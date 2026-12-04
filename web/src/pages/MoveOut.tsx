import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { inr, num, showDate, text, today } from '../lib/format'
import { supabase, type FlatStatus, type Tenancy } from '../lib/supabase'

interface TenancyInfo extends Tenancy {
  renters: { full_name: string }
  flats: { label: string; building_id: string; buildings: { name: string } }
}

export default function MoveOut() {
  const { tenancyId } = useParams()
  const navigate = useNavigate()
  const [t, setT] = useState<TenancyInfo | null>(null)
  const [end, setEnd] = useState(today())
  const [meter, setMeter] = useState('')
  const [after, setAfter] = useState<FlatStatus>('vacant')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('tenancies')
      .select('*, renters(full_name), flats(label, building_id, buildings(name))')
      .eq('id', tenancyId!)
      .single()
      .then(({ data, error }) => {
        setT(data as TenancyInfo)
        setError(error?.message ?? null)
      })
  }, [tenancyId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.rpc('move_out', {
      p_tenancy_id: tenancyId,
      p_end_date: end,
      p_end_meter_reading: num(meter),
      p_flat_status: after,
      p_notes: text(notes),
    })
    setBusy(false)
    if (error) setError(error.message)
    else navigate(`/buildings/${t!.flats.building_id}`)
  }

  if (!t) return <p className="muted">{error ?? 'Loading…'}</p>

  return (
    <div className="narrow-page">
      <p>
        <Link to={`/buildings/${t.flats.building_id}`}>← {t.flats.buildings.name}</Link>
      </p>
      <h2>
        Move out: {t.renters.full_name} from flat {t.flats.label}
      </h2>
      <p className="muted">
        Living here since {showDate(t.start_date)} · rent {inr(t.monthly_rent)} · advance {inr(t.advance_amount)}
      </p>
      {error && <p className="error">{error}</p>}
      <form onSubmit={submit}>
        <label>
          Move-out date
          <input required type="date" value={end} onChange={(e) => setEnd(e.target.value)} min={t.start_date} />
        </label>
        <label>
          Final electricity meter reading
          <input type="number" min="0" step="0.01" inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} />
        </label>
        <label>
          After move-out the flat is
          <select value={after} onChange={(e) => setAfter(e.target.value as FlatStatus)}>
            <option value="vacant">Vacant (to let again)</option>
            <option value="owner_occupied">Kept by the owner</option>
            <option value="inactive">Not in use</option>
          </select>
        </label>
        <label>
          Notes (advance refund, damages, etc.)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <p className="muted">The final bill and advance refund will be handled in the payments step.</p>
        <button className="danger" disabled={busy}>
          {busy ? 'Saving…' : 'Confirm move out'}
        </button>
      </form>
    </div>
  )
}
