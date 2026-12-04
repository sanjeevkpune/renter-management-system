import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { BUILDING_STATUS_LABEL, FLAT_STATUS_LABEL, text } from '../lib/format'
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
      setName('')
      setAddress('')
      load()
    }
  }

  const visible = buildings.filter((b) => showSold || b.status === 'active')
  const hidden = buildings.length - visible.length

  return (
    <div>
      <h2>Buildings</h2>
      {error && <p className="error">{error}</p>}
      <div className="grid">
        {visible.map((b) => {
          const own = flats.filter((f) => f.building_id === b.id)
          const counts = own.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.status]: (acc[f.status] ?? 0) + 1 }), {})
          return (
            <Link to={`/buildings/${b.id}`} className="card link-card" key={b.id}>
              <h3>
                {b.name} {b.status !== 'active' && <span className="badge">{BUILDING_STATUS_LABEL[b.status]}</span>}
              </h3>
              <p className="muted">{own.length} flats</p>
              <ul className="plain">
                {Object.entries(counts).map(([status, n]) => (
                  <li key={status}>
                    {FLAT_STATUS_LABEL[status as Flat['status']]}: {n}
                  </li>
                ))}
              </ul>
            </Link>
          )
        })}
      </div>
      {(hidden > 0 || showSold) && (
        <button className="link" onClick={() => setShowSold(!showSold)}>
          {showSold ? 'Hide sold / unused buildings' : `Show ${hidden} sold / unused building(s)`}
        </button>
      )}

      <h3>Add a building</h3>
      <form className="inline" onSubmit={add}>
        <input required placeholder="Building name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button>Add building</button>
      </form>
    </div>
  )
}
