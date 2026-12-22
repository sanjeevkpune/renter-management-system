import { useEffect, useState } from 'react'
import { t, uiDate } from '../lib/prefs'
import { Link } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { Avatar, EmptyState, PageHeader, Skeleton } from '../components/ui'
import { inr, today } from '../lib/format'
import { supabase, type FlatOverview, type Renter, type Settlement } from '../lib/supabase'

export default function Renters() {
  const [renters, setRenters] = useState<Renter[]>([])
  const [current, setCurrent] = useState<FlatOverview[]>([])
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'now' | 'past'>('now')
  const [ended, setEnded] = useState<Settlement[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      supabase.from('renters').select('*').order('full_name'),
      supabase.from('flat_overview').select('*').not('renter_id', 'is', null),
      supabase.from('tenancy_settlement').select('*').not('end_date', 'is', null).order('end_date', { ascending: false }),
    ]).then(([r, f, e]) => {
      setEnded((e.data as Settlement[]) ?? [])
      setRenters((r.data as Renter[]) ?? [])
      setCurrent((f.data as FlatOverview[]) ?? [])
      setError(r.error?.message ?? f.error?.message ?? e.error?.message ?? null)
      setLoaded(true)
    })
  }, [])

  const flatOf = (id: string) => current.find((f) => f.renter_id === id)
  const lastStay = (id: string) => ended.find((e) => e.renter_id === id)
  const match = (r: Renter) => !q || `${r.full_name} ${r.phone ?? ''}`.toLowerCase().includes(q.toLowerCase())
  const living = renters.filter((r) => flatOf(r.id))
  // Booked flats whose move-in date is still ahead: listed, but not counted as living there.
  const upcoming = (id: string) => {
    const d = flatOf(id)?.start_date
    return d && d > today() ? d : null
  }
  const livingNow = living.filter((r) => !upcoming(r.id)).length
  const comingSoon = living.length - livingNow
  const movedOut = renters
    .filter((r) => !flatOf(r.id) && lastStay(r.id))
    .sort((a, b) => (lastStay(b.id)!.end_date ?? '').localeCompare(lastStay(a.id)!.end_date ?? ''))
  const list = (tab === 'now' ? living : movedOut).filter(match)
  const toSettle = movedOut.filter((r) => Math.abs(Number(lastStay(r.id)!.net_due)) >= 0.5).length

  return (
    <div>
      <PageHeader
        title={t('Renters')}
        subtitle={
          t('{n} living in your flats now', { n: livingNow }) + (comingSoon ? `, ${t('{n} moving in soon', { n: comingSoon })}` : '')
        }
      />
      <div className="filter-bar" style={{ marginTop: 0 }}>
        <div className="search">
          <Icon name="search" size={18} />
          <input type="search" aria-label={t('Search name or phone')} placeholder={t('Search name or phone')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="tabs two">
          <button aria-pressed={tab === 'now'} className={tab === 'now' ? 'tab active' : 'tab'} onClick={() => setTab('now')}>
            {t('Living now')} ({livingNow}){comingSoon ? ` + ${comingSoon} ${t('moving in')}` : ''}
          </button>
          <button aria-pressed={tab === 'past'} className={tab === 'past' ? 'tab active' : 'tab'} onClick={() => setTab('past')}>
            {t('Moved out')} ({movedOut.length}){toSettle ? `, ${t('{n} to settle', { n: toSettle })}` : ''}
          </button>
        </div>
      </div>
      {error ? (
        <ErrorNote>{error}</ErrorNote>
      ) : !loaded ? (
        <Skeleton rows={5} />
      ) : list.length === 0 ? (
        <EmptyState icon="users" title={t(q ? 'No renter matches that' : tab === 'past' ? 'Nobody has moved out yet' : 'No renters yet')}>
          {t(q ? 'Try part of the name, or the last few digits of the number.' : tab === 'past' ? 'Renters who move out are listed here with their documents and settlement.' : ADD_HINT)}
        </EmptyState>
      ) : (
        <div className="card list-card">
          {list.map((r) => {
            const f = flatOf(r.id)
            return (
              <Link key={r.id} className="list-row" to={`/renters/${r.id}`}>
                <Avatar name={r.full_name} size={44} />
                <div className="grow">
                  <div className="title ellipsis">{r.full_name}</div>
                  {f && (
                    <div className="sub">
                      {t('Flat')} {f.label}, {f.building_name}
                    </div>
                  )}
                  <div className="sub row" style={{ gap: 6 }}>
                    {r.phone && (
                      <>
                        <Icon name="phone" size={13} /> {r.phone}
                      </>
                    )}
                  </div>
                </div>
                <div className="end">
                  {f ? (
                    <>
                      {upcoming(r.id) ? (
                        <span className="badge amber">
                          {t('Moves in')} {uiDate(upcoming(r.id))}
                        </span>
                      ) : (
                        <span className="sub num">{t('{x} a month', { x: inr(f.monthly_rent) })}</span>
                      )}
                    </>
                  ) : (
                    <MovedOutBadge s={lastStay(r.id)} />
                  )}
                </div>
                <Icon name="chevron" size={18} className="chev" />
              </Link>
            )
          })}
        </div>
      )}
      <p className="muted small" style={{ marginTop: 14 }}>
        {t(ADD_HINT)}
      </p>
    </div>
  )
}

const ADD_HINT = 'To add a renter, open a vacant flat in Buildings and tap Move in.'

function MovedOutBadge({ s }: { s?: Settlement }) {
  if (!s) return <span className="badge">{t('Moved out')}</span>
  const net = Number(s.net_due)
  return (
    <>
      {Math.abs(net) < 0.5 ? (
        <span className="badge green">{t('Settled')}</span>
      ) : net > 0 ? (
        <span className="badge red">{t('Owes {x}', { x: inr(net) })}</span>
      ) : (
        <span className="badge amber">{t('Refund {x}', { x: inr(-net) })}</span>
      )}
      <span className="sub">
        {t('Flat')} {s.flat_label}, {t('left {d}', { d: uiDate(s.end_date) })}
      </span>
    </>
  )
}
