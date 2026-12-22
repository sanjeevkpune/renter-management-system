import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Facade from '../components/Facade'
import Icon from '../components/Icon'
import { EmptyState, PageHeader, Progress, Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
import { BUILDING_STATUS_LABEL, FLAT_STATUS_LABEL, text } from '../lib/format'
import { t, tn } from '../lib/prefs'
import { supabase, type Building, type Flat } from '../lib/supabase'

export default function Buildings() {
  const [buildings, setBuildings] = useState<Building[]>([])
  const [flats, setFlats] = useState<Flat[]>([])
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [showSold, setShowSold] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const [b, f] = await Promise.all([
      supabase.from('buildings').select('*').order('name'),
      supabase.from('flats').select('*'),
    ])
    setError(b.error?.message ?? f.error?.message ?? null)
    setBuildings((b.data as Building[]) ?? [])
    setFlats((f.data as Flat[]) ?? [])
    setLoaded(true)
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

  // Same count as Home: flats kept for the owner are not for rent.
  const rentable = flats.filter((f) => (f.status === 'let' || f.status === 'vacant') && visible.some((b) => b.id === f.building_id))

  return (
    <div>
      <PageHeader
        title={t('Buildings')}
        subtitle={rentable.length ? t('{a} of your {b} flats are let', { a: rentable.filter((f) => f.status === 'let').length, b: rentable.length }) : undefined}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid">
        {visible.map((b) => {
          const own = flats.filter((f) => f.building_id === b.id)
          const counts = own.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.status]: (acc[f.status] ?? 0) + 1 }), {})
          const lettable = (counts.let ?? 0) + (counts.vacant ?? 0)
          const occ = lettable ? ((counts.let ?? 0) / lettable) * 100 : 0
          return (
            <Link to={`/buildings/${b.id}`} className="card link-card building-card" key={b.id}>
              <div className="building-cover">
                <div>
                  <h3>{b.name}</h3>
                  {b.address && <div className="small">{b.address}</div>}
                </div>
                {b.status !== 'active' && <span className="badge plain">{t(BUILDING_STATUS_LABEL[b.status])}</span>}
                {own.length > 0 && (
                  <Facade
                    small
                    flats={own.map((f) => ({
                      id: f.id,
                      label: f.label,
                      state: f.status === 'let' ? 'let' : f.status === 'vacant' ? 'vacant' : 'other',
                    }))}
                  />
                )}
              </div>
              <div className="building-body">
                <div className="occupancy">
                  <div className="row-between">
                    <span>{t('Flats let')}</span>
                    <strong style={{ color: 'var(--text)' }}>{t('{a} of {b}', { a: counts.let ?? 0, b: lettable })}</strong>
                  </div>
                  <Progress value={occ} tone={occ === 100 ? 'green' : 'brand'} />
                </div>
                <div className="chips">
                  <span className="badge brand plain">{tn(own.length, '{n} flat', '{n} flats')}</span>
                  {Object.entries(counts).map(([status, n]) => (
                    <span key={status} className={`badge ${status === 'let' ? 'green' : status === 'vacant' ? 'amber' : ''}`}>
                      {n} {t(FLAT_STATUS_LABEL[status as Flat['status']]).toLowerCase()}
                    </span>
                  ))}
                </div>
              </div>
            </Link>
          )
        })}
      </div>
      {!loaded && <Skeleton rows={2} />}
      {loaded && visible.length === 0 && !error && (
        <EmptyState icon="building" title={t('No buildings yet')}>
          {t('Start with the building name below. Then add its flats and renters.')}
        </EmptyState>
      )}
      {(hidden > 0 || showSold) && (
        <button className="link" style={{ marginTop: 10 }} onClick={() => setShowSold(!showSold)}>
          {showSold ? t('Hide sold and unused buildings') : tn(hidden, 'Show {n} sold or unused building', 'Show {n} sold or unused buildings')}
        </button>
      )}

      <section className="section">
        <div className="card stack">
          <h2 className="row">
            <Icon name="plus" size={18} /> {t('Add a building')}
          </h2>
          <form className="inline" onSubmit={add}>
            <input required aria-label={t('Building name')} placeholder={t('Building name')} value={name} onChange={(e) => setName(e.target.value)} />
            <input aria-label={t('Address (optional)')} placeholder={t('Address (optional)')} value={address} onChange={(e) => setAddress(e.target.value)} />
            <button>{t('Add building')}</button>
          </form>
        </div>
      </section>
    </div>
  )
}
