import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Icon, { type IconName } from '../components/Icon'
import { EmptyState, PageHeader, Section, StatCard } from '../components/ui'
import { toast } from '../components/Toaster'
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
    if (!error) toast('Expense deleted')
    load()
  }

  const byCat = Object.keys(EXPENSE_LABEL)
    .map((c) => [c, shown.filter((e) => e.category === c).reduce((sum, e) => sum + Number(e.amount), 0)] as const)
    .filter(([, v]) => v > 0)
    .sort((x, y) => y[1] - x[1])
  const thisMonth = shown.filter((e) => e.spent_on.startsWith(today().slice(0, 7))).reduce((sum, e) => sum + Number(e.amount), 0)

  return (
    <div>
      <PageHeader title="Expenses" subtitle="Maintenance, taxes, repairs and bills you paid">
        <select className="compact" value={fy} onChange={(e) => setFy(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              FY {y}
            </option>
          ))}
        </select>
      </PageHeader>
      <div className="stats">
        <StatCard icon="wallet" tone="red" label={`FY ${fy}`} value={inr(Math.round(total))} />
        <StatCard icon="calendar" tone="amber" label="This month" value={inr(Math.round(thisMonth))} />
        <StatCard icon="chart" tone="violet" label="Biggest" value={byCat[0] ? EXPENSE_LABEL[byCat[0][0] as ExpenseCategory] : '–'} />
      </div>
      <section className="section">
        <AddExpense buildings={buildings.filter((b) => b.status === 'active')} onAdded={load} />
      </section>
      {error && <p className="error">{error}</p>}
      <Section
        title={`${shown.length} expense(s)`}
        action={
          <select className="compact" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All buildings</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        }
      >
        {shown.length === 0 ? (
          <EmptyState icon="wallet" title="No expenses recorded">
            Nothing for this year yet.
          </EmptyState>
        ) : (
          <div className="card list-card">
            {shown.map((e) => (
              <div className="list-row expense-row" key={e.id}>
                <span className={`cat-icon cat-${e.category}`}>
                  <Icon name={CAT_ICON[e.category]} size={20} />
                </span>
                <div className="grow">
                  <div className="title">
                    {EXPENSE_LABEL[e.category]}
                    {e.period_label && <span className="muted"> ({e.period_label})</span>}
                  </div>
                  <div className="sub">
                    {showDate(e.spent_on)} · {e.buildings?.name ?? 'General'}
                    {e.vendor && ` · ${e.vendor}`}
                    {e.description && ` · ${e.description}`}
                  </div>
                </div>
                <div className="end">
                  <strong className="num">{inr(e.amount)}</strong>
                </div>
                <button className="link icon-btn" title="Delete" aria-label="Delete expense" onClick={() => remove(e.id)}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}

const CAT_ICON: Record<ExpenseCategory, IconName> = {
  maintenance: 'settings',
  municipal_tax: 'building',
  electricity_board: 'zap',
  water: 'sparkle',
  repairs: 'edit',
  loan_interest: 'rupee',
  other: 'wallet',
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
      toast(`Expense of ${inr(Number(amount))} saved`)
      setAmount('')
      setVendor('')
      setDescription('')
      onAdded()
    }
  }

  return (
    <details className="card">
      <summary>
        <span className="row">
          <span className="stat-icon tone-brand" style={{ margin: 0 }}>
            <Icon name="plus" size={18} />
          </span>
          Add an expense
        </span>
      </summary>
      <form onSubmit={submit} className="form-grid two">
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
        {error && <p className="error span-2">{error}</p>}
        <div className="span-2">
          <button disabled={busy}>
            <Icon name="check" size={16} /> {busy ? 'Saving…' : 'Save expense'}
          </button>
        </div>
      </form>
    </details>
  )
}
