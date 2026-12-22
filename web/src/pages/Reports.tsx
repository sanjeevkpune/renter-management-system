import { useEffect, useMemo, useState } from 'react'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { EmptyState, PageHeader, Progress, Section } from '../components/ui'
import { EXPENSE_LABEL, financialYear, inr, today, yearRange } from '../lib/format'
import { loadSettings, supabase } from '../lib/supabase'
import { buildTaxPackPdf, type LedgerEntry } from '../lib/taxpack'

type Entry = LedgerEntry

const INCOME_LABEL: Record<string, string> = {
  rent_electricity: 'Rent & electricity',
  advance_in: 'Advances received',
  advance_out: 'Advances refunded',
  other_income: 'Other income',
}
const label = (c: string) => INCOME_LABEL[c] ?? EXPENSE_LABEL[c.replace('expense_', '') as keyof typeof EXPENSE_LABEL] ?? c
const isExpense = (c: string) => c.startsWith('expense_')
const cell = (v: number) => (Math.abs(v) < 0.005 ? '–' : inr(v))
const sum = (xs: Entry[], f: (e: Entry) => number = (e) => Number(e.amount)) => xs.reduce((s, e) => s + f(e), 0)

export default function Reports() {
  const [kind, setKind] = useState<'fy' | 'cy'>('fy')
  const [year, setYear] = useState(financialYear(today()))
  const [building, setBuilding] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [error, setError] = useState<string | null>(null)

  const thisFy = Number(financialYear(today()).slice(0, 4))
  const thisCy = Number(today().slice(0, 4))
  const years =
    kind === 'fy'
      ? Array.from({ length: 6 }, (_, i) => thisFy - i).map((y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`)
      : Array.from({ length: 6 }, (_, i) => String(thisCy - i))

  useEffect(() => {
    const [from, to] = yearRange(year)
    supabase
      .from('ledger')
      .select('*')
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('entry_date')
      .then(({ data, error }) => {
        setEntries((data as Entry[]) ?? [])
        setError(error?.message ?? null)
      })
  }, [year])

  // Every active building, plus any other building that has money in this year.
  const [allBuildings, setAllBuildings] = useState<{ id: string; name: string; status: string }[]>([])
  useEffect(() => {
    supabase
      .from('buildings')
      .select('id, name, status')
      .order('name')
      .then(({ data }) => setAllBuildings((data as { id: string; name: string; status: string }[]) ?? []))
  }, [])
  const buildings = useMemo(() => {
    const m = new Map(allBuildings.filter((b) => b.status === 'active').map((b) => [b.id, b.name]))
    for (const e of entries) if (e.building_id && !m.has(e.building_id)) m.set(e.building_id, e.building_name)
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [allBuildings, entries])
  const shown = entries.filter((e) => !building || e.building_id === building)
  const income = shown.filter((e) => !isExpense(e.category))
  const expenses = shown.filter((e) => isExpense(e.category))
  const rent = shown.filter((e) => e.category === 'rent_electricity')

  const [from] = yearRange(year)
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 + i, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })

  function downloadCsv() {
    const rows = [
      ['Date', 'Building', 'Type', 'Details', 'Mode', 'Amount'],
      ...shown.map((e) => [e.entry_date, e.building_name, label(e.category), e.description ?? '', e.mode ?? '', String(e.amount)]),
    ]
    const csv = '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `rentals-${year}${building ? '-' + buildings.find(([id]) => id === building)?.[1] : ''}.csv`.replace(/\s+/g, '-')
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function downloadTaxPack() {
    const doc = buildTaxPackPdf(year, shown, await loadSettings())
    const b = building ? '-' + buildings.find(([id]) => id === building)?.[1] : ''
    doc.save(`Rental-income-FY-${year}${b}.pdf`.replace(/\s+/g, '-'))
  }

  const monthly = months.map((m) => {
    const e = shown.filter((x) => x.entry_date.startsWith(m))
    return {
      m,
      r: sum(e.filter((x) => x.category === 'rent_electricity')),
      o: sum(e.filter((x) => !isExpense(x.category) && x.category !== 'rent_electricity')),
      x: -sum(e.filter((y) => isExpense(y.category))),
      net: sum(e),
    }
  })
  const peak = Math.max(1, ...monthly.map((v) => Math.max(v.r + v.o, v.x)))
  const cats = Object.keys(EXPENSE_LABEL)
    .map((c) => [c, -sum(expenses.filter((e) => e.category === 'expense_' + c))] as const)
    .filter(([, v]) => v)
    .sort((a, b) => b[1] - a[1])
  const catMax = Math.max(1, ...cats.map(([, v]) => v))
  const monthShort = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' })

  return (
    <div>
      <PageHeader title="Reports" subtitle="Income, expenses and profit for the year">
        {kind === 'fy' && (
          <button onClick={downloadTaxPack} disabled={!shown.length}>
            <Icon name="file" size={16} /> Tax statement (ITR)
          </button>
        )}
        <button className="secondary" onClick={downloadCsv} disabled={!shown.length}>
          <Icon name="download" size={16} /> Excel (CSV)
        </button>
      </PageHeader>
      <div className="inline-controls" style={{ marginBottom: 16 }}>
        <select
          aria-label="Type of year"
          className="compact"
          value={kind}
          onChange={(e) => {
            const k = e.target.value as 'fy' | 'cy'
            setKind(k)
            setYear(k === 'fy' ? financialYear(today()) : String(thisCy))
          }}
        >
          <option value="fy">Financial year (Apr–Mar)</option>
          <option value="cy">Calendar year (Jan–Dec)</option>
        </select>
        <select aria-label="Year" className="compact" value={year} onChange={(e) => setYear(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              {kind === 'fy' ? `FY ${y}` : y}
            </option>
          ))}
        </select>
        <select aria-label="Building" className="compact" value={building} onChange={(e) => setBuilding(e.target.value)}>
          <option value="">All buildings</option>
          {buildings.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="hero">
        <div className="eyebrow">Net profit, {kind === 'fy' ? `FY ${year}` : year}</div>
        <div className="hero-figures" style={{ marginTop: 6 }}>
          <div className="big num">{inr(sum(shown))}</div>
          <div className="hero-split">
            <div>
              <span className="label">Money in</span>
              <strong className="num">{inr(sum(income))}</strong>
            </div>
            <div>
              <span className="label">Expenses</span>
              <strong className="num">{inr(-sum(expenses))}</strong>
            </div>
            <div>
              <span className="label">Electricity part</span>
              <strong className="num">{inr(sum(rent, (e) => Number(e.electricity_part)))}</strong>
            </div>
          </div>
        </div>
      </section>
      <p className="muted small" style={{ marginTop: 10 }}>
        Rent & electricity collected {inr(sum(rent))}. Money in includes advances received, less advances refunded.
      </p>

      <Section
        title="Month by month"
        action={
          <span className="legend">
            <span>
              <i style={{ background: 'var(--brand)' }} />
              In
            </span>
            <span>
              <i style={{ background: '#c9705f' }} />
              Out
            </span>
          </span>
        }
      >
        <div className="card">
          <div className="bars" role="img" aria-label="Money in and out for each month. The table below has the figures.">
            {monthly.map((v) => (
              <div className="bar-col" key={v.m} title={`${monthShort(v.m)}: in ${inr(v.r + v.o)}, out ${inr(v.x)}`}>
                <div className="bar-stack">
                  <span className="bar in" style={{ height: `${((v.r + v.o) / peak) * 100}%` }} />
                  <span className="bar out" style={{ height: `${(v.x / peak) * 100}%` }} />
                </div>
                <small>{monthShort(v.m)}</small>
              </div>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Rent & elec.</th>
                <th className="num">Other in</th>
                <th className="num">Expenses</th>
                <th className="num">Net</th>
              </tr>
            </thead>
            <tbody>
              {monthly.map((v) => (
                <tr key={v.m}>
                  <td>{new Date(v.m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td>
                  <td className="num">{cell(v.r)}</td>
                  <td className="num">{cell(v.o)}</td>
                  <td className="num">{cell(v.x)}</td>
                  <td className="num">
                    <strong className={v.net < 0 ? 'amount-neg' : ''}>{cell(v.net)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>Total</th>
                <th className="num">{inr(sum(rent))}</th>
                <th className="num">{inr(sum(income) - sum(rent))}</th>
                <th className="num">{inr(-sum(expenses))}</th>
                <th className="num">{inr(sum(shown))}</th>
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      {!building && buildings.length > 0 && (
        <Section title="By building">
          <div className="stats cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
            {buildings.map(([id, name]) => {
              const b = entries.filter((e) => e.building_id === id)
              return (
                <div className="card stack" key={id}>
                  <div className="row">
                    <span className="stat-icon tone-brand" style={{ margin: 0 }}>
                      <Icon name="building" size={18} />
                    </span>
                    <strong className="grow">{name}</strong>
                    <strong className="num amount-pos">{inr(sum(b))}</strong>
                  </div>
                  <div className="breakdown">
                    <div>
                      <span>Rent & elec.</span>
                      <strong className="num">{inr(sum(b.filter((e) => e.category === 'rent_electricity')))}</strong>
                    </div>
                    <div>
                      <span>Advances</span>
                      <strong className="num">{inr(sum(b.filter((e) => e.category.startsWith('advance'))))}</strong>
                    </div>
                    <div>
                      <span>Expenses</span>
                      <strong className="num">{inr(-sum(b.filter((e) => isExpense(e.category))))}</strong>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </Section>
      )}

      <Section title="Expenses by type">
        {cats.length === 0 ? (
          <EmptyState icon="wallet" title="No expenses in this period">Repairs, taxes and bills you add under Expenses are totalled here.</EmptyState>
        ) : (
          <div className="card cat-bars">
            {cats.map(([c, v]) => (
              <div className="cat-bar" key={c}>
                <div className="row-between">
                  <span>{label('expense_' + c)}</span>
                  <strong className="num">{inr(v)}</strong>
                </div>
                <Progress value={(v / catMax) * 100} tone="red" />
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}
