import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BILL_STATUS_LABEL, inr, monthName, num, showDate, today } from '../lib/format'
import { supabase, type SheetRow } from '../lib/supabase'

export default function Bills() {
  const [params, setParams] = useSearchParams()
  const month = params.get('month') ?? today().slice(0, 7)
  const building = params.get('building') ?? ''
  const [rows, setRows] = useState<SheetRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('month_sheet', { p_month: `${month}-01` })
    setRows((data as SheetRow[]) ?? [])
    setError(error?.message ?? null)
    setLoading(false)
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  const buildings = useMemo(() => [...new Map(rows.map((r) => [r.building_id, r.building_name])).entries()], [rows])
  const shown = rows.filter((r) => !building || r.building_id === building)
  const billed = shown.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
  const collected = shown.reduce((s, r) => s + Number(r.paid_amount ?? 0), 0)
  const missing = shown.filter((r) => !r.bill_id).length

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  return (
    <div>
      <div className="row-between wrap">
        <h2>Bills for {monthName(month)}</h2>
        <input type="month" value={month} onChange={(e) => e.target.value && set('month', e.target.value)} />
      </div>
      {buildings.length > 1 && (
        <div className="tabs">
          <button className={!building ? 'tab active' : 'tab'} onClick={() => set('building', '')}>
            All
          </button>
          {buildings.map(([id, name]) => (
            <button key={id} className={building === id ? 'tab active' : 'tab'} onClick={() => set('building', id)}>
              {name}
            </button>
          ))}
        </div>
      )}
      <div className="stats">
        <div className="stat">
          <span className="muted small">Billed</span>
          <strong>{inr(billed)}</strong>
        </div>
        <div className="stat">
          <span className="muted small">Collected</span>
          <strong>{inr(collected)}</strong>
        </div>
        <div className="stat">
          <span className="muted small">Pending</span>
          <strong>{inr(billed - collected)}</strong>
        </div>
      </div>
      {missing > 0 && <p className="muted">Enter this month's meter reading for {missing} flat(s) to create their bills.</p>}
      {error && <p className="error">{error}</p>}
      {!loading && shown.length === 0 && <p className="muted">No renters in this month.</p>}
      <div className="flat-list">
        {shown.map((r) => (
          <BillCard key={r.tenancy_id} row={r} month={month} onSaved={load} />
        ))}
      </div>
    </div>
  )
}

function BillCard({ row, month, onSaved }: { row: SheetRow; month: string; onSaved: () => void }) {
  const [editing, setEditing] = useState(!row.bill_id)
  const [reading, setReading] = useState(row.current_reading?.toString() ?? '')
  const [rent, setRent] = useState((row.rent_amount ?? row.monthly_rent).toString())
  const [other, setOther] = useState(row.other_amount ? row.other_amount.toString() : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const units = reading === '' ? null : Number(reading) - Number(row.previous_reading)
  const preview =
    Number(rent || 0) + (units != null && row.rate_per_unit != null ? units * Number(row.rate_per_unit) : 0) + Number(other || 0)

  async function save() {
    setBusy(true)
    const { error } = await supabase.rpc('save_bill', {
      p_tenancy_id: row.tenancy_id,
      p_month: `${month}-01`,
      p_current_reading: num(reading),
      p_rent_amount: Number(rent),
      p_other_amount: num(other) ?? 0,
      p_other_note: null,
    })
    setBusy(false)
    setError(error?.message ?? null)
    if (!error) {
      setEditing(false)
      onSaved()
    }
  }

  return (
    <div className="card bill-card">
      <div className="row-between">
        <div>
          <strong>
            {row.building_name} · {row.flat_label}
          </strong>
          <div>
            <Link to={`/renters/${row.renter_id}`}>{row.renter_name}</Link>
          </div>
        </div>
        {row.status && <span className={`badge status-${row.status}`}>{BILL_STATUS_LABEL[row.status]}</span>}
      </div>

      {editing ? (
        <div className="bill-form">
          <label>
            Meter reading now (last: {row.previous_reading})
            <input type="number" inputMode="decimal" step="0.01" min={row.previous_reading} value={reading} onChange={(e) => setReading(e.target.value)} />
          </label>
          <label>
            Rent (₹)
            <input type="number" inputMode="numeric" min="0" value={rent} onChange={(e) => setRent(e.target.value)} />
          </label>
          <label>
            Other charges (₹)
            <input type="number" inputMode="numeric" min="0" value={other} onChange={(e) => setOther(e.target.value)} />
          </label>
          {row.rate_per_unit == null && <p className="error small">Set an electricity rate for {row.building_name} first (Buildings page).</p>}
          <p className="small">
            {units != null && units >= 0 && row.rate_per_unit != null && (
              <>
                {units} units × {inr(row.rate_per_unit)} = {inr(units * Number(row.rate_per_unit))} ·{' '}
              </>
            )}
            Total <strong>{inr(preview)}</strong>
          </p>
          {error && <p className="error small">{error}</p>}
          <div className="actions">
            <button disabled={busy} onClick={save}>
              {busy ? 'Saving…' : row.bill_id ? 'Update bill' : 'Create bill'}
            </button>
            {row.bill_id && (
              <button className="secondary" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <p className="small">
            Rent {inr(row.rent_amount)}
            {row.units != null && row.current_reading != null && (
              <>
                {' '}
                · Electricity {row.current_reading} − {row.previous_reading} = {row.units} units = {inr(row.electricity_amount)}
              </>
            )}
            {!!row.other_amount && <> · Other {inr(row.other_amount)}</>}
          </p>
          <div className="row-between">
            <div>
              <strong>{inr(row.total_amount)}</strong>
              <span className="muted small">
                {' '}
                · paid {inr(row.paid_amount)} · due {showDate(row.due_date)}
              </span>
            </div>
            <div className="actions">
              <button className="link" onClick={() => setEditing(true)}>
                Edit
              </button>
              {row.status !== 'paid' && (
                <Link className="button" to={`/payments/new?tenancy=${row.tenancy_id}&bill=${row.bill_id}`}>
                  Record payment
                </Link>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
