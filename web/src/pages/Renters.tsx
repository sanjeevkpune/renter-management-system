import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, type FlatOverview, type Renter } from '../lib/supabase'

export default function Renters() {
  const [renters, setRenters] = useState<Renter[]>([])
  const [current, setCurrent] = useState<FlatOverview[]>([])
  const [q, setQ] = useState('')
  const [showPast, setShowPast] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('renters').select('*').order('full_name'),
      supabase.from('flat_overview').select('*').not('renter_id', 'is', null),
    ]).then(([r, f]) => {
      setRenters((r.data as Renter[]) ?? [])
      setCurrent((f.data as FlatOverview[]) ?? [])
    })
  }, [])

  const flatOf = (id: string) => current.find((f) => f.renter_id === id)
  const list = renters
    .filter((r) => showPast || flatOf(r.id))
    .filter((r) => !q || `${r.full_name} ${r.phone ?? ''}`.toLowerCase().includes(q.toLowerCase()))

  return (
    <div>
      <h2>Renters</h2>
      <form className="inline" onSubmit={(e) => e.preventDefault()}>
        <input placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="inline-label">
          <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> include past renters
        </label>
      </form>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Phone</th>
            <th>Lives in</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const f = flatOf(r.id)
            return (
              <tr key={r.id}>
                <td>
                  <Link to={`/renters/${r.id}`}>{r.full_name}</Link>
                </td>
                <td>{r.phone}</td>
                <td>{f ? `${f.building_name}, ${f.label}` : <span className="muted">moved out</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted">To add a renter, open a vacant flat in Buildings and tap Move in.</p>
    </div>
  )
}
