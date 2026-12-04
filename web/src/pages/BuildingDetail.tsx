import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BUILDING_STATUS_LABEL, FLAT_STATUS_LABEL, inr, showDate, text, today } from '../lib/format'
import { supabase, type Building, type ElectricityRate, type FlatOverview, type FlatStatus } from '../lib/supabase'

export default function BuildingDetail() {
  const { id } = useParams()
  const [building, setBuilding] = useState<Building | null>(null)
  const [flats, setFlats] = useState<FlatOverview[]>([])
  const [rates, setRates] = useState<ElectricityRate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const load = useCallback(async () => {
    const [b, f, r] = await Promise.all([
      supabase.from('buildings').select('*').eq('id', id!).single(),
      supabase.from('flat_overview').select('*').eq('building_id', id!).order('label'),
      supabase.from('electricity_rates').select('*').eq('building_id', id!).order('effective_from', { ascending: false }),
    ])
    setError(b.error?.message ?? f.error?.message ?? r.error?.message ?? null)
    setBuilding(b.data as Building)
    setFlats((f.data as FlatOverview[]) ?? [])
    setRates((r.data as ElectricityRate[]) ?? [])
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  async function run(op: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await op
    setError(error?.message ?? null)
    await load()
    return !error
  }

  if (!building) return <p className="muted">{error ?? 'Loading…'}</p>

  const current = rates.find((r) => r.effective_from <= today())

  return (
    <div>
      <p>
        <Link to="/buildings">← Buildings</Link>
      </p>
      {error && <p className="error">{error}</p>}
      {editing ? (
        <EditBuilding
          building={building}
          onSave={async (patch) => (await run(supabase.from('buildings').update(patch).eq('id', building.id))) && setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="row-between">
          <div>
            <h2>
              {building.name} {building.status !== 'active' && <span className="badge">{BUILDING_STATUS_LABEL[building.status]}</span>}
            </h2>
            {building.address && <p className="muted">{building.address}</p>}
            {building.sold_on && <p className="muted">Sold on {showDate(building.sold_on)}</p>}
          </div>
          <button className="secondary" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      )}

      <h3>Flats</h3>
      <div className="flat-list">
        {flats.map((f) => (
          <FlatRow key={f.id} flat={f} onChange={(patch) => run(supabase.from('flats').update(patch).eq('id', f.id))} />
        ))}
        {flats.length === 0 && <p className="muted">No flats yet. Add the first one below.</p>}
      </div>
      <AddFlat onAdd={(label, floor) => run(supabase.from('flats').insert({ building_id: building.id, label, floor }))} />

      <h3>Electricity rate</h3>
      <p>
        {current ? (
          <>
            Current rate: <strong>{inr(current.rate_per_unit)} per unit</strong> (from {showDate(current.effective_from)})
          </>
        ) : (
          <span className="muted">No rate set yet.</span>
        )}
      </p>
      <AddRate
        onAdd={(rate, from) => run(supabase.from('electricity_rates').insert({ building_id: building.id, rate_per_unit: rate, effective_from: from }))}
      />
      {rates.length > 1 && (
        <details>
          <summary className="muted">Earlier rates</summary>
          <ul className="plain">
            {rates.map((r) => (
              <li key={r.id}>
                {inr(r.rate_per_unit)} from {showDate(r.effective_from)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function FlatRow({ flat, onChange }: { flat: FlatOverview; onChange: (patch: Partial<FlatOverview>) => Promise<boolean> }) {
  const [label, setLabel] = useState(flat.label)
  const [editing, setEditing] = useState(false)
  return (
    <div className="card flat-card">
      <div className="flat-main">
        {editing ? (
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={async () => {
              if (label.trim() && label !== flat.label) await onChange({ label: label.trim() })
              setEditing(false)
            }}
            autoFocus
          />
        ) : (
          <button className="link flat-label" title="Rename" onClick={() => setEditing(true)}>
            {flat.label}
          </button>
        )}
        <div>
          {flat.tenancy_id ? (
            <>
              <Link to={`/renters/${flat.renter_id}`}>{flat.renter_name}</Link>
              <div className="muted small">
                {inr(flat.monthly_rent)} / month · since {showDate(flat.start_date)}
              </div>
            </>
          ) : (
            <select value={flat.status === 'let' ? 'vacant' : flat.status} onChange={(e) => onChange({ status: e.target.value as FlatStatus })}>
              <option value="vacant">{FLAT_STATUS_LABEL.vacant}</option>
              <option value="owner_occupied">{FLAT_STATUS_LABEL.owner_occupied}</option>
              <option value="inactive">{FLAT_STATUS_LABEL.inactive}</option>
            </select>
          )}
        </div>
      </div>
      {flat.tenancy_id ? (
        <Link className="button secondary" to={`/tenancies/${flat.tenancy_id}/move-out`}>
          Move out
        </Link>
      ) : (
        flat.status === 'vacant' && (
          <Link className="button" to={`/flats/${flat.id}/move-in`}>
            Move in
          </Link>
        )
      )}
    </div>
  )
}

function AddFlat({ onAdd }: { onAdd: (label: string, floor: string | null) => Promise<boolean> }) {
  const [label, setLabel] = useState('')
  const [floor, setFloor] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await onAdd(label.trim(), text(floor))) {
      setLabel('')
      setFloor('')
    }
  }
  return (
    <form className="inline" onSubmit={submit}>
      <input required placeholder="New flat number / name" value={label} onChange={(e) => setLabel(e.target.value)} />
      <input placeholder="Floor (optional)" value={floor} onChange={(e) => setFloor(e.target.value)} />
      <button>Add flat</button>
    </form>
  )
}

function AddRate({ onAdd }: { onAdd: (rate: number, from: string) => Promise<boolean> }) {
  const [rate, setRate] = useState('')
  const [from, setFrom] = useState(today().slice(0, 8) + '01')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await onAdd(Number(rate), from)) setRate('')
  }
  return (
    <form className="inline" onSubmit={submit}>
      <input required type="number" step="0.01" min="0" placeholder="₹ per unit" value={rate} onChange={(e) => setRate(e.target.value)} />
      <label className="inline-label">
        from
        <input required type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <button>Set new rate</button>
    </form>
  )
}

function EditBuilding({
  building,
  onSave,
  onCancel,
}: {
  building: Building
  onSave: (patch: Partial<Building>) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(building.name)
  const [address, setAddress] = useState(building.address ?? '')
  const [status, setStatus] = useState(building.status)
  const [soldOn, setSoldOn] = useState(building.sold_on ?? '')
  const [notes, setNotes] = useState(building.notes ?? '')
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ name: name.trim(), address: text(address), status, sold_on: status === 'sold' ? text(soldOn) : null, notes: text(notes) })
      }}
    >
      <label>
        Name
        <input required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Address
        <input value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label>
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value as Building['status'])}>
          <option value="active">Active</option>
          <option value="sold">Sold</option>
          <option value="inactive">Not in use</option>
        </select>
      </label>
      {status === 'sold' && (
        <label>
          Sold on
          <input type="date" value={soldOn} onChange={(e) => setSoldOn(e.target.value)} />
        </label>
      )}
      <label>
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <p className="muted">A sold building keeps all its history for reports.</p>
      <div className="actions">
        <button>Save</button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

