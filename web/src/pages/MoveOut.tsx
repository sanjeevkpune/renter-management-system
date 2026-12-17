import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { Avatar, PageHeader, Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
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
    else {
      toast(`${t!.renters.full_name} moved out`)
      navigate(`/renters/${t!.renter_id}`, { replace: true })
    }
  }

  if (!t) return error ? <p className="error">{error}</p> : <Skeleton rows={3} />

  return (
    <div className="narrow-page">
      <PageHeader back={{ to: `/buildings/${t.flats.building_id}`, label: t.flats.buildings.name }} title="Move out" />
      <div className="card row" style={{ marginBottom: 14 }}>
        <Avatar name={t.renters.full_name} size={48} />
        <div className="grow">
          <strong>{t.renters.full_name}</strong>
          <div className="muted small">
            Flat {t.flats.label} · since {showDate(t.start_date)} · rent {inr(t.monthly_rent)} · advance {inr(t.advance_amount)}
          </div>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <form onSubmit={submit} className="card form-grid">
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
        <p className="muted small">
          After moving out, the renter is listed under Renters › Moved out with their documents, payments and a settlement
          summary (dues against the advance), where you can record the advance refund.
        </p>
        <button className="danger block" disabled={busy}>
          <Icon name="doorOut" size={18} /> {busy ? 'Saving…' : 'Confirm move out'}
        </button>
      </form>
    </div>
  )
}
