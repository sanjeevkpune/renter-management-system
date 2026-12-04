import { useEffect, useState } from 'react'
import { supabase, type Building, type Flat } from '../lib/supabase'

const STATUS_LABEL: Record<Flat['status'], string> = {
  let: 'Let out',
  vacant: 'Vacant',
  owner_occupied: 'Owner occupied',
  inactive: 'Not in use',
}

export default function Home() {
  const [buildings, setBuildings] = useState<Building[]>([])
  const [flats, setFlats] = useState<Flat[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      supabase.from('buildings').select('*').order('name'),
      supabase.from('flats').select('id, building_id, label, status'),
    ]).then(([b, f]) => {
      if (b.error || f.error) setError((b.error ?? f.error)!.message)
      setBuildings((b.data as Building[]) ?? [])
      setFlats((f.data as Flat[]) ?? [])
    })
  }, [])

  return (
    <div>
      <h2>Buildings</h2>
      {error && <p className="error">{error}</p>}
      <div className="grid">
        {buildings.map((b) => {
          const own = flats.filter((f) => f.building_id === b.id)
          const counts = own.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.status]: (acc[f.status] ?? 0) + 1 }), {})
          return (
            <div className="card" key={b.id}>
              <h3>
                {b.name} {b.status !== 'active' && <span className="badge">{b.status}</span>}
              </h3>
              <p className="muted">{own.length} flats</p>
              <ul className="plain">
                {Object.entries(counts).map(([status, n]) => (
                  <li key={status}>
                    {STATUS_LABEL[status as Flat['status']]}: {n}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      <p className="muted">Flats, renters, bills and payments arrive in the next steps.</p>
    </div>
  )
}
