export const inr = (n: number | null | undefined) =>
  n == null ? '' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })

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
