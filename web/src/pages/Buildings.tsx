import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { EmptyState, PageHeader, Progress } from '../components/ui'
import { toast } from '../components/Toaster'
import { BUILDING_STATUS_LABEL, FLAT_STATUS_LABEL, plural, text } from '../lib/format'
import { supabase, type Building, type Flat } from '../lib/supabase'

export default function Buildings() {
  const [buildings, setBuildings] = useState<Building[]>([])
  const [flats, setFlats] = useState<Flat[]>([])
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [showSold, setShowSold] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [b, f] = await Promise.all([
      supabase.from('buildings').select('*').order('name'),
      supabase.from('flats').select('*'),
    ])
    setError(b.error?.message ?? f.error?.message ?? null)
    setBuildings((b.data as Building[]) ?? [])
    setFlats((f.data as Flat[]) ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('buildings').insert({ name: name.trim(), address: text(address) })
    setError(error?.message ?? null)
    if (!error) {
      toast(`${name.trim()} added`)
      setName('')
      setAddress('')
      load()
    }
  }

  const visible = buildings.filter((b) => showSold || b.status === 'active')
  const hidden = buildings.length - visible.length

  const totalFlats = flats.filter((f) => visible.some((b) => b.id === f.building_id))
  const covers = ['', 'alt', 'alt2']

  return (
    <div>
      <PageHeader
        title="Buildings"
        subtitle={`${plural(visible.length, 'building')} · ${plural(totalFlats.length, 'flat')} · ${totalFlats.filter((f) => f.status === 'let').length} let`}
      />
      {error && <p className="error">{error}</p>}
      <div className="grid">
        {visible.map((b, i) => {
          const own = flats.filter((f) => f.building_id === b.id)
          const counts = own.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.status]: (acc[f.status] ?? 0) + 1 }), {})
          const lettable = (counts.let ?? 0) + (counts.vacant ?? 0)
          const occ = lettable ? ((counts.let ?? 0) / lettable) * 100 : 0
          return (
            <Link to={`/buildings/${b.id}`} className="card link-card building-card" key={b.id}>
              <div className={`building-cover ${covers[i % covers.length]}`}>
                <Icon name="building" size={64} className="glyph" />
                <div>
                  <h3>{b.name}</h3>
                  {b.address && <div className="small" style={{ opacity: 0.85 }}>{b.address}</div>}
                </div>
                {b.status !== 'active' && <span className="badge plain">{BUILDING_STATUS_LABEL[b.status]}</span>}
              </div>
              <div className="building-body">
                <div className="occupancy">
                  <div className="row-between">
                    <span>Occupancy</span>
                    <strong style={{ color: 'var(--text)' }}>{Math.round(occ)}%</strong>
                  </div>
                  <Progress value={occ} />
                </div>
                <div className="chips">
                  <span className="badge brand plain">{plural(own.length, 'flat')}</span>
                  {Object.entries(counts).map(([status, n]) => (
                    <span key={status} className={`badge ${status === 'let' ? 'green' : status === 'vacant' ? 'amber' : ''}`}>
                      {FLAT_STATUS_LABEL[status as Flat['status']]}: {n}
                    </span>
                  ))}
                </div>
              </div>
            </Link>
          )
        })}
      </div>
      {visible.length === 0 && !error && <EmptyState icon="building" title="No buildings yet">Add your first building below.</EmptyState>}
      {(hidden > 0 || showSold) && (
        <button className="link" style={{ marginTop: 10 }} onClick={() => setShowSold(!showSold)}>
          {showSold ? 'Hide sold / unused buildings' : `Show ${hidden} sold / unused building(s)`}
        </button>
      )}

      <section className="section">
        <div className="card stack">
          <h2 className="row">
            <Icon name="plus" size={18} /> Add a building
          </h2>
          <form className="inline" onSubmit={add}>
            <input required placeholder="Building name" value={name} onChange={(e) => setName(e.target.value)} />
            <input placeholder="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} />
            <button>Add building</button>
          </form>
        </div>
      </section>
    </div>
  )
}
