import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { EXPENSE_LABEL, financialYear, inr, num, showDate, text, today, yearRange, type ExpenseCategory } from '../lib/format'
import { supabase, type Building } from '../lib/supabase'

interface Expense {
  id: string
  building_id: string | null
  category: ExpenseCategory
  amount: number
  spent_on: string
  vendor: string | null
  description: string | null
  period_label: string | null
  buildings: { name: string } | null
}

export default function Expenses() {
  const [fy, setFy] = useState(financialYear(today()))
  const [buildings, setBuildings] = useState<Building[]>([])
  const [items, setItems] = useState<Expense[]>([])
  const [filter, setFilter] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [from, to] = yearRange(fy)
    const { data, error } = await supabase
      .from('expenses')
      .select('id, building_id, category, amount, spent_on, vendor, description, period_label, buildings(name)')
      .gte('spent_on', from)
      .lte('spent_on', to)
      .order('spent_on', { ascending: false })
    setItems((data as unknown as Expense[]) ?? [])
    setError(error?.message ?? null)
  }, [fy])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    supabase
      .from('buildings')
      .select('*')
      .order('name')
      .then(({ data }) => setBuildings((data as Building[]) ?? []))
  }, [])

  const shown = items.filter((e) => !filter || e.building_id === filter)
  const total = shown.reduce((s, e) => s + Number(e.amount), 0)
  const thisFy = Number(financialYear(today()).slice(0, 4))
  const years = Array.from({ length: 6 }, (_, i) => thisFy - i).map((y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`)

  async function remove(id: string) {
    if (!window.confirm('Delete this expense?')) return
    const { error } = await supabase.from('expenses').delete().eq('id', id)
    setError(error?.message ?? null)
    load()
  }

  return (
    <div>
      <div className="row-between wrap">
        <h2>Expenses</h2>
        <select value={fy} onChange={(e) => setFy(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              FY {y}
            </option>
          ))}
        </select>
      </div>
      <AddExpense buildings={buildings.filter((b) => b.status === 'active')} onAdded={load} />
      {error && <p className="error">{error}</p>}
      <div className="row-between wrap">
        <h3>
          FY {fy}: {inr(total)}
        </h3>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All buildings</option>
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 && <p className="muted">No expenses recorded for this year.</p>}
      <div className="flat-list">
        {shown.map((e) => (
          <div className="card flat-card" key={e.id}>
            <div>
              <strong>{inr(e.amount)}</strong> · {EXPENSE_LABEL[e.category]}
              {e.period_label && ` (${e.period_label})`}
              <div className="muted small">
                {showDate(e.spent_on)} · {e.buildings?.name ?? 'General'}
                {e.vendor && ` · ${e.vendor}`}
                {e.description && ` · ${e.description}`}
              </div>
            </div>
            <button className="link" onClick={() => remove(e.id)}>
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function AddExpense({ buildings, onAdded }: { buildings: Building[]; onAdded: () => void }) {
  const [building, setBuilding] = useState('')
  const [category, setCategory] = useState<ExpenseCategory>('maintenance')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today())
  const [vendor, setVendor] = useState('')
  const [description, setDescription] = useState('')
  const [period, setPeriod] = useState(financialYear(today()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('expenses').insert({
      building_id: building || null,
      category,
      amount: num(amount),
      spent_on: date,
      vendor: text(vendor),
      description: text(description),
      period_label: category === 'municipal_tax' ? text(period) : null,
    })
    setBusy(false)
    setError(error?.message ?? null)
    if (!error) {
      setAmount('')
      setVendor('')
      setDescription('')
      onAdded()
    }
  }

  return (
    <details className="card" open>
      <summary>
        <strong>Add an expense</strong>
      </summary>
      <form onSubmit={submit} className="expense-form">
        <label>
          Building
          <select value={building} onChange={(e) => setBuilding(e.target.value)}>
            <option value="">General (not one building)</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type
          <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {Object.entries(EXPENSE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Amount (₹)
          <input required type="number" min="1" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          Date paid
          <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {category === 'municipal_tax' && (
          <label>
            Tax for year
            <input value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="2026-27" />
          </label>
        )}
        <label>
          Paid to (plumber, electrician, corporation…)
          <input value={vendor} onChange={(e) => setVendor(e.target.value)} />
        </label>
        <label>
          What for
          <input value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Saving…' : 'Save expense'}</button>
      </form>
    </details>
  )
}
