import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { Avatar, EmptyState, PageHeader, Section, Skeleton, StatCard } from '../components/ui'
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

  if (!building) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={4} />

  const current = rates.find((r) => r.effective_from <= today())

  const letCount = flats.filter((f) => f.tenancy_id).length
  // Same rule as Home: flats kept by the owner or not in use are not counted as lettable.
  const lettable = flats.filter((f) => f.tenancy_id || f.status === 'vacant' || f.status === 'let').length
  const rentRoll = flats.reduce((sum, f) => sum + Number(f.monthly_rent ?? 0), 0)

  return (
    <div>
      {editing ? (
        <>
          <PageHeader title={`Edit ${building.name}`} back={{ to: '/buildings', label: 'Buildings' }} />
          {error && <ErrorNote>{error}</ErrorNote>}
          <EditBuilding
            building={building}
            onSave={async (patch) => (await run(supabase.from('buildings').update(patch).eq('id', building.id))) && setEditing(false)}
            onCancel={() => setEditing(false)}
          />
        </>
      ) : (
        <>
          <PageHeader
            back={{ to: '/buildings', label: 'Buildings' }}
            title={
              <span className="row wrap">
                {building.name} {building.status !== 'active' && <span className="badge">{BUILDING_STATUS_LABEL[building.status]}</span>}
              </span>
            }
            subtitle={
              <>
                {building.address}
                {building.sold_on && <>, Sold on {showDate(building.sold_on)}</>}
              </>
            }
          >
            <button className="secondary" onClick={() => setEditing(true)}>
              <Icon name="edit" size={16} /> Edit
            </button>
          </PageHeader>
          {error && <ErrorNote>{error}</ErrorNote>}
        </>
      )}

      <div className="stats">
        <StatCard icon="building" tone="brand" label="Flats let" value={`${letCount}/${lettable}`} />
        <StatCard icon="rupee" tone="green" label="Monthly rent" value={inr(rentRoll)} />
        <StatCard icon="zap" tone="amber" label="Electricity per unit" value={current ? inr(current.rate_per_unit) : '–'} />
      </div>

      <Section title="Flats">
        {flats.length === 0 ? (
          <EmptyState icon="building" title="No flats yet">Add each flat below, then tap Move in to put a renter in it.</EmptyState>
        ) : (
          <div className="flat-grid">
            {flats.map((f) => (
              <FlatRow key={f.id} flat={f} onChange={(patch) => run(supabase.from('flats').update(patch).eq('id', f.id))} />
            ))}
          </div>
        )}
        <div className="card">
          <AddFlat onAdd={(label, floor) => run(supabase.from('flats').insert({ building_id: building.id, label, floor }))} />
        </div>
      </Section>

      <Section title="Electricity rate">
        <div className="card stack">
          <div className="row">
            <span className="stat-icon tone-amber" style={{ margin: 0 }}>
              <Icon name="zap" size={18} />
            </span>
            {current ? (
              <div>
                <strong>{inr(current.rate_per_unit)} per unit</strong>
                <div className="muted small">since {showDate(current.effective_from)}</div>
              </div>
            ) : (
              <span className="muted">No rate set yet. Bills need it to work out the electricity charge.</span>
            )}
          </div>
          <AddRate
            onAdd={(rate, from) => run(supabase.from('electricity_rates').insert({ building_id: building.id, rate_per_unit: rate, effective_from: from }))}
          />
          {rates.length > 1 && (
            <details className="plain">
              <summary>Earlier rates</summary>
              <div className="chips" style={{ marginTop: 10 }}>
                {rates.map((r) => (
                  <span className="badge plain" key={r.id}>
                    {inr(r.rate_per_unit)} from {showDate(r.effective_from)}
                  </span>
                ))}
              </div>
            </details>
          )}
        </div>
      </Section>
    </div>
  )
}

function FlatRow({ flat, onChange }: { flat: FlatOverview; onChange: (patch: Partial<FlatOverview>) => Promise<boolean> }) {
  const [label, setLabel] = useState(flat.label)
  const [editing, setEditing] = useState(false)
  const kind = flat.tenancy_id ? '' : flat.status === 'vacant' ? 'vacant' : 'muted-card'
  return (
    <div className={`card flat-card ${kind}`}>
      <div className="flat-head">
        {editing ? (
          <input
            aria-label="Flat number or name"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={async () => {
              if (label.trim() && label !== flat.label) await onChange({ label: label.trim() })
              setEditing(false)
            }}
            autoFocus
          />
        ) : (
          <button className="flat-no" title="Rename this flat" aria-label={`Flat ${flat.label}. Rename`} onClick={() => setEditing(true)}>
            {flat.label}
          </button>
        )}
        <div className="grow">
          {flat.tenancy_id ? (
            <>
              <Link to={`/renters/${flat.renter_id}`} className="row" style={{ gap: 8, color: 'var(--text)', fontWeight: 650 }}>
                <Avatar name={flat.renter_name ?? '?'} size={26} />
                <span className="ellipsis">{flat.renter_name}</span>
              </Link>
              <div className="muted small" style={{ marginTop: 4 }}>
                {flat.start_date && flat.start_date > today() ? (
                  <span className="badge amber">Moves in {showDate(flat.start_date)}</span>
                ) : (
                  <>since {showDate(flat.start_date)}</>
                )}
              </div>
            </>
          ) : (
            <select aria-label={`Status of flat ${flat.label}`} className="compact" value={flat.status === 'let' ? 'vacant' : flat.status} onChange={(e) => onChange({ status: e.target.value as FlatStatus })}>
              <option value="vacant">{FLAT_STATUS_LABEL.vacant}</option>
              <option value="owner_occupied">{FLAT_STATUS_LABEL.owner_occupied}</option>
              <option value="inactive">{FLAT_STATUS_LABEL.inactive}</option>
            </select>
          )}
        </div>
      </div>
      <div className="flat-foot">
        {flat.tenancy_id ? (
          <>
            <div>
              <strong className="num">{inr(flat.monthly_rent)}</strong>
              <span className="muted small"> / month</span>
            </div>
            <Link className="button secondary sm" to={`/tenancies/${flat.tenancy_id}/move-out`}>
              <Icon name="doorOut" size={16} /> Move out
            </Link>
          </>
        ) : flat.status === 'vacant' ? (
          <>
            <span className="badge amber">Vacant</span>
            <Link className="button sm" to={`/flats/${flat.id}/move-in`}>
              <Icon name="doorIn" size={16} /> Move in
            </Link>
          </>
        ) : (
          <span className="badge">{FLAT_STATUS_LABEL[flat.status]}</span>
        )}
      </div>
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
      <input required aria-label="New flat number or name" placeholder="New flat number or name" value={label} onChange={(e) => setLabel(e.target.value)} />
      <input aria-label="Floor (optional)" placeholder="Floor (optional)" value={floor} onChange={(e) => setFloor(e.target.value)} />
      <button>
        <Icon name="plus" size={16} /> Add flat
      </button>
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
      <input required type="number" step="0.01" min="0" aria-label="New rate, rupees per unit" placeholder="₹ per unit" value={rate} onChange={(e) => setRate(e.target.value)} />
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
      className="card form-grid"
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
      <p className="muted small">A sold building keeps all its history for reports.</p>
      <div className="actions">
        <button>Save building</button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

