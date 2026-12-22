export const inr = (n: number | null | undefined) => {
  if (n == null) return ''
  const v = Number(n) || 0
  // Whole rupees stay "₹8,000"; amounts with paise always show two digits ("₹63,485.50").
  const paise = Math.round(Math.abs(v) * 100) % 100 !== 0
  // Negative amounts read "−₹15,000", not "₹-15,000".
  return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 })
}

/** "1 flat", "2 flats" */
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/**
 * Checks an Indian mobile number typed in any common way ("98765 43210",
 * "+91 98765-43210", "098765..."). Returns the 10 digits, or null if it is
 * not a valid mobile number. Empty input returns ''.
 */
export function cleanMobile(v: string): string | null {
  const d = v.replace(/\D/g, '')
  if (!d) return ''
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d
  return /^\d{10}$/.test(ten) ? ten : null
}
export const MOBILE_ERROR = 'Enter a 10-digit mobile number (for example 98765 43210).'

/** Whole days from one YYYY-MM-DD date to another, counting both ends. */
export const daysInclusive = (from: string, to: string) =>
  Math.round((new Date(to + 'T00:00:00').getTime() - new Date(from + 'T00:00:00').getTime()) / 864e5) + 1

/** Days in the month of a YYYY-MM-DD (or YYYY-MM) date. */
export const daysInMonth = (d: string) => {
  const [y, m] = d.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** Last day of the month of a YYYY-MM date, as YYYY-MM-DD. */
export const monthEnd = (ym: string) => `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`

/** Short form for big headline numbers: ₹1.17L, ₹63.5K, ₹2.3Cr. */
export const inrShort = (n: number | null | undefined) => {
  const v = Number(n) || 0
  const a = Math.abs(v)
  const fmt = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: x < 10 ? 2 : 1 })
  if (a >= 1e7) return `₹${fmt(v / 1e7)}Cr`
  if (a >= 1e5) return `₹${fmt(v / 1e5)}L`
  if (a >= 1e3) return `₹${fmt(v / 1e3)}K`
  return inr(v)
}

export const today = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD in local time

export const showDate = (d: string | null | undefined) =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export const FLAT_STATUS_LABEL = {
  let: 'Let out',
  vacant: 'Vacant',
  owner_occupied: 'Owner occupied',
  inactive: 'Not in use',
} as const

export const BUILDING_STATUS_LABEL = { active: 'Active', sold: 'Sold', inactive: 'Not in use' } as const

/** Turns an empty form field into null and a number field into a number. */
export const num = (v: string) => (v.trim() === '' ? null : Number(v))
export const text = (v: string) => (v.trim() === '' ? null : v.trim())

export const MODE_LABEL = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  online_gateway: 'Online',
} as const

export const PURPOSE_LABEL = {
  bill: 'Rent & electricity',
  advance: 'Advance / deposit',
  advance_refund: 'Advance refund (paid back)',
  other: 'Other',
} as const

export const BILL_STATUS_LABEL = { paid: 'Paid', partly_paid: 'Part paid', due: 'Due', overdue: 'Overdue' } as const

/** "2026-12-01" -> "December 2026" */
export const monthName = (d: string | null | undefined) =>
  d ? new Date(d.slice(0, 7) + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : ''

/** Amount in Indian words, e.g. 12500 -> "Twelve Thousand Five Hundred Rupees Only". */
export function rupeesInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
    'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]} ${ones[n % 10]}`.trim())
  const three = (n: number) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred ${two(n % 100)}`.trim() : two(n))
  const words = (n: number): string => {
    if (n === 0) return 'Zero'
    const parts: string[] = []
    const crore = Math.floor(n / 1e7)
    const lakh = Math.floor((n % 1e7) / 1e5)
    const thousand = Math.floor((n % 1e5) / 1e3)
    const rest = n % 1e3
    if (crore) parts.push(`${words(crore)} Crore`)
    if (lakh) parts.push(`${two(lakh)} Lakh`)
    if (thousand) parts.push(`${two(thousand)} Thousand`)
    if (rest) parts.push(three(rest))
    return parts.join(' ')
  }
  const rupees = Math.floor(amount)
  const paise = Math.round((amount - rupees) * 100)
  return `${words(rupees)} Rupees${paise ? ` and ${two(paise)} Paise` : ''} Only`
}

export const EXPENSE_LABEL = {
  maintenance: 'Maintenance',
  municipal_tax: 'Municipal tax',
  electricity_board: 'Electricity board bill',
  water: 'Water',
  repairs: 'Repairs',
  loan_interest: 'Home loan interest',
  other: 'Other',
} as const
export type ExpenseCategory = keyof typeof EXPENSE_LABEL

/** Indian financial year label for a date, e.g. 2026-12-04 -> "2026-27". */
export function financialYear(d: string): string {
  const [y, m] = d.split('-').map(Number)
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/** Date range of a financial year label ("2026-27") or calendar year ("2026"). */
export function yearRange(label: string): [string, string] {
  if (label.includes('-')) {
    const start = Number(label.slice(0, 4))
    return [`${start}-04-01`, `${start + 1}-03-31`]
  }
  return [`${label}-01-01`, `${label}-12-31`]
}

/** 1 -> "1st", 5 -> "5th", 22 -> "22nd" */
export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}
