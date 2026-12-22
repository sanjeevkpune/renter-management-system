import { jsPDF } from 'jspdf'
import { EXPENSE_LABEL, showDate } from './format'
import type { Settings } from './supabase'

/** One row of the ledger view (money in and out). */
export interface LedgerEntry {
  entry_date: string
  building_id: string | null
  building_name: string
  category: string
  amount: number
  electricity_part: number
  mode: string | null
  description: string | null
}

const rs = (n: number) =>
  (n < 0 ? '- ' : '') + 'Rs. ' + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const sum = (xs: LedgerEntry[], f: (e: LedgerEntry) => number = (e) => Number(e.amount)) => xs.reduce((s, e) => s + f(e), 0)

export interface PropertyTax {
  building: string
  rent: number
  electricity: number
  otherIncome: number
  municipalTax: number
  nav: number
  standard: number
  interest: number
  income: number
  expenses: [string, number][]
}

/**
 * Figures for "Income from house property" (Schedule HP) per building, from
 * rent actually received in the year. Electricity collected is passed through
 * to the electricity board, and advances are refundable deposits, so neither
 * counts as rent.
 */
export function propertyTax(entries: LedgerEntry[]): PropertyTax[] {
  const byBuilding = new Map<string, LedgerEntry[]>()
  for (const e of entries) {
    if (e.building_name === 'General' && !e.building_id) continue
    byBuilding.set(e.building_name, [...(byBuilding.get(e.building_name) ?? []), e])
  }
  return [...byBuilding.entries()].map(([building, xs]) => {
    const paid = xs.filter((e) => e.category === 'rent_electricity')
    const electricity = sum(paid, (e) => Number(e.electricity_part))
    const rent = sum(paid) - electricity
    const otherIncome = sum(xs.filter((e) => e.category === 'other_income'))
    const municipalTax = -sum(xs.filter((e) => e.category === 'expense_municipal_tax'))
    const interest = -sum(xs.filter((e) => e.category === 'expense_loan_interest'))
    const nav = rent - municipalTax
    const standard = nav > 0 ? Math.round(nav * 0.3 * 100) / 100 : 0
    const expenses = Object.keys(EXPENSE_LABEL)
      .filter((c) => c !== 'municipal_tax' && c !== 'loan_interest')
      .map((c) => [EXPENSE_LABEL[c as keyof typeof EXPENSE_LABEL], -sum(xs.filter((e) => e.category === 'expense_' + c))] as [string, number])
      .filter(([, v]) => Math.abs(v) > 0.005)
    return { building, rent, electricity, otherIncome, municipalTax, nav, standard, interest, income: nav - standard - interest, expenses }
  })
}

/** Year-end statement to hand to the CA / use while filing ITR. */
export function buildTaxPackPdf(fy: string, entries: LedgerEntry[], s: Settings): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 16
  let y = 18
  const ensure = (h: number) => {
    if (y + h > H - 16) {
      doc.addPage()
      y = 18
    }
  }
  doc.setFont('helvetica', 'bold').setFontSize(15).text('Rental income statement', W / 2, y, { align: 'center' })
  y += 6
  const next = Number(fy.slice(0, 4)) + 1
  doc.setFont('helvetica', 'normal').setFontSize(10)
  doc.text(`Financial year ${fy} (1 Apr ${fy.slice(0, 4)} to 31 Mar ${next}) · Assessment year ${next}-${String((next + 1) % 100).padStart(2, '0')}`, W / 2, y, {
    align: 'center',
  })
  if (s.owner_name) {
    y += 5
    doc.text(`Owner: ${s.owner_name}`, W / 2, y, { align: 'center' })
  }
  y += 6
  doc.setDrawColor(31, 95, 139).setLineWidth(0.6).line(M, y, W - M, y)
  y += 8

  const row = (label: string, value: number | string, opts: { bold?: boolean; indent?: number; muted?: boolean } = {}) => {
    ensure(6)
    doc.setTextColor(opts.muted ? 110 : 0)
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(10)
    doc.text(label, M + (opts.indent ?? 0), y)
    doc.text(typeof value === 'number' ? rs(value) : value, W - M, y, { align: 'right' })
    doc.setTextColor(0)
    y += 6
  }

  const props = propertyTax(entries)
  for (const p of props) {
    ensure(70)
    doc.setFont('helvetica', 'bold').setFontSize(12).text(p.building, M, y)
    y += 7
    row('Rent received in the year', p.rent)
    row('Less: municipal / property tax paid', -p.municipalTax, { indent: 4 })
    row('Net annual value', p.nav, { bold: true })
    row('Less: standard deduction, 30% of net annual value (section 24a)', -p.standard, { indent: 4 })
    row('Less: interest on home loan (section 24b)', -p.interest, { indent: 4 })
    row('Income from house property', p.income, { bold: true })
    y += 1
    row('For information: electricity collected from renters (passed to the board)', p.electricity, { muted: true })
    if (p.otherIncome) row('For information: other money received (declare under the right head)', p.otherIncome, { muted: true })
    if (p.expenses.length) {
      ensure(8)
      doc.setFont('helvetica', 'italic').setFontSize(9).setTextColor(110)
      doc.text('Other expenses (already covered by the 30% deduction, not claimed separately):', M, y)
      doc.setTextColor(0)
      y += 5
      for (const [k, v] of p.expenses) row(k, v, { indent: 4, muted: true })
    }
    y += 4
    doc.setDrawColor(210).setLineWidth(0.2).line(M, y - 3, W - M, y - 3)
    y += 3
  }

  if (props.length > 1) {
    ensure(30)
    doc.setFont('helvetica', 'bold').setFontSize(12).text('All buildings', M, y)
    y += 7
    row('Total rent received', props.reduce((a, p) => a + p.rent, 0))
    row('Total income from house property', props.reduce((a, p) => a + p.income, 0), { bold: true })
    y += 4
  }

  ensure(30)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(90)
  const notes = [
    'Prepared from the rent and expenses recorded in the app. Figures use rent actually received in the year.',
    'Security deposits (advances) are refundable and are not income, so they are left out.',
    'Interest on a loan for a let-out property has no upper limit, but a loss from house property can be set off against other income only up to Rs. 2,00,000 a year.',
    'Please check these figures with your chartered accountant before filing.',
    `Generated on ${showDate(new Date().toISOString().slice(0, 10))}.`,
  ]
  for (const n of notes) {
    const lines = doc.splitTextToSize('• ' + n, W - 2 * M)
    ensure(lines.length * 4.2)
    doc.text(lines, M, y)
    y += lines.length * 4.2
  }
  return doc
}
