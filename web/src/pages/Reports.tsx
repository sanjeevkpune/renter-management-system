import { useEffect, useMemo, useState } from 'react'
import { EXPENSE_LABEL, financialYear, inr, today, yearRange } from '../lib/format'
import { supabase } from '../lib/supabase'

interface Entry {
  entry_date: string
  building_id: string | null
  building_name: string
  category: string
  amount: number
  electricity_part: number
  mode: string | null
  description: string | null
}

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

  const buildings = useMemo(
    () => [...new Map(entries.filter((e) => e.building_id).map((e) => [e.building_id!, e.building_name])).entries()],
    [entries],
  )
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

  return (
    <div>
      <h2>Reports</h2>
      <div className="inline-controls">
        <select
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
        <select value={year} onChange={(e) => setYear(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              {kind === 'fy' ? `FY ${y}` : y}
            </option>
          ))}
        </select>
        <select value={building} onChange={(e) => setBuilding(e.target.value)}>
          <option value="">All buildings</option>
          {buildings.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="stats">
        <div className="stat">
          <span className="muted small">Money in</span>
          <strong>{inr(sum(income))}</strong>
        </div>
        <div className="stat">
          <span className="muted small">Expenses</span>
          <strong>{inr(-sum(expenses))}</strong>
        </div>
        <div className="stat">
          <span className="muted small">Net</span>
          <strong>{inr(sum(shown))}</strong>
        </div>
      </div>
      <p className="muted small">
        Rent & electricity collected {inr(sum(rent))} (of which electricity about {inr(sum(rent, (e) => Number(e.electricity_part)))}). Money
        in includes advances received, less advances refunded.
      </p>

      {!building && buildings.length > 0 && (
        <>
          <h3>By building</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Building</th>
                  <th>Rent & elec.</th>
                  <th>Advances (net)</th>
                  <th>Expenses</th>
                  <th>Net</th>
                </tr>
              </thead>
              <tbody>
                {buildings.map(([id, name]) => {
                  const b = entries.filter((e) => e.building_id === id)
                  return (
                    <tr key={id}>
                      <td>{name}</td>
                      <td>{inr(sum(b.filter((e) => e.category === 'rent_electricity')))}</td>
                      <td>{inr(sum(b.filter((e) => e.category.startsWith('advance'))))}</td>
                      <td>{inr(-sum(b.filter((e) => isExpense(e.category))))}</td>
                      <td>
                        <strong>{inr(sum(b))}</strong>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3>Month by month</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Month</th>
              <th>Rent & elec.</th>
              <th>Other in</th>
              <th>Expenses</th>
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const e = shown.filter((x) => x.entry_date.startsWith(m))
              const r = e.filter((x) => x.category === 'rent_electricity')
              const o = e.filter((x) => !isExpense(x.category) && x.category !== 'rent_electricity')
              const x = e.filter((y) => isExpense(y.category))
              return (
                <tr key={m}>
                  <td>{new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td>
                  <td>{cell(sum(r))}</td>
                  <td>{cell(sum(o))}</td>
                  <td>{cell(-sum(x))}</td>
                  <td>{cell(sum(e))}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th>Total</th>
              <th>{inr(sum(rent))}</th>
              <th>{inr(sum(income) - sum(rent))}</th>
              <th>{inr(-sum(expenses))}</th>
              <th>{inr(sum(shown))}</th>
            </tr>
          </tfoot>
        </table>
      </div>

      <h3>Expenses by type</h3>
      {expenses.length === 0 && <p className="muted">No expenses in this period.</p>}
      <ul className="plain">
        {Object.keys(EXPENSE_LABEL).map((c) => {
          const v = -sum(expenses.filter((e) => e.category === 'expense_' + c))
          return v ? (
            <li key={c}>
              {label('expense_' + c)}: <strong>{inr(v)}</strong>
            </li>
          ) : null
        })}
      </ul>

      <p>
        <button className="secondary" onClick={downloadCsv} disabled={!shown.length}>
          Download for Excel (CSV)
        </button>
      </p>
    </div>
  )
}
