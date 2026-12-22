import { supabase, type SheetRow } from './supabase'

interface PastBill {
  id: string
  tenancy_id: string
  billing_month: string
  total_amount: number
  paid_amount: number
  balance: number
}

const PAGE = 1000

/** What a renter owes in all: this month's bill plus unpaid months before it. */
export const totalDue = (r: SheetRow) => Math.max(Number(r.balance ?? r.total_amount ?? 0), 0) + Number(r.earlier_due ?? 0)

/** Has something to pay, for this month or an earlier one. */
export const owes = (r: SheetRow) => Boolean(r.bill_id && r.status !== 'paid') || Number(r.earlier_due ?? 0) > 0

/** Late: this month's bill is overdue, or an earlier month is still unpaid. */
export const isLate = (r: SheetRow) => r.status === 'overdue' || Number(r.earlier_due ?? 0) > 0

/** The bill a payment should go to first: the oldest unpaid one (any extra moves on to later bills). */
export const billToPay = (r: SheetRow) => r.earlier_bill_id ?? r.bill_id

/** Adds to each row of a month's sheet what is still unpaid from the months before it. */
export async function withEarlierDues(rows: SheetRow[], month: string): Promise<SheetRow[]> {
  if (!rows.length) return rows
  const bills: PastBill[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('bill_balances')
      .select('id, tenancy_id, billing_month, total_amount, paid_amount, balance')
      .in('tenancy_id', [...new Set(rows.map((r) => r.tenancy_id))])
      .lte('billing_month', `${month}-01`)
      .order('billing_month')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    bills.push(...((data ?? []) as PastBill[]))
    if ((data ?? []).length < PAGE) break
  }
  return rows.map((r) => {
    const own = bills.filter((b) => b.tenancy_id === r.tenancy_id)
    // Billed less paid up to this month, so money paid extra on one bill also covers an older one.
    const net = own.reduce((s, b) => s + Number(b.total_amount) - Number(b.paid_amount), 0)
    const earlier = Math.round((net - Math.max(Number(r.balance ?? 0), 0)) * 100) / 100
    const unpaid = own.filter((b) => !b.billing_month.startsWith(month) && Number(b.balance) >= 0.5)
    if (earlier < 0.5 || !unpaid.length) return r
    return { ...r, earlier_due: earlier, earlier_months: unpaid.map((b) => b.billing_month), earlier_bill_id: unpaid[0]!.id }
  })
}
