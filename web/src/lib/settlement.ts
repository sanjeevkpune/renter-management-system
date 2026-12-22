import { jsPDF } from 'jspdf'
import { monthName, showDate } from './format'
import { logMessage } from './messages'
import { sharePdf } from './share'
import { supabase, type Settings, type Settlement } from './supabase'

const rs = (n: number | null | undefined) =>
  'Rs. ' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export interface Deduction {
  id: string
  tenancy_id: string
  description: string
  amount: number
  created_at: string
}

interface UnpaidBill {
  billing_month: string
  total_amount: number
  paid_amount: number
  balance: number
}

/** Move-out settlement sheet: advance, dues, deductions and the final amount. */
export function buildSettlementPdf(s: Settlement, renterName: string, unpaid: UnpaidBill[], deductions: Deduction[], set: Settings) {
  const doc = new jsPDF({ unit: 'mm', format: 'a5' })
  const W = doc.internal.pageSize.getWidth()
  const M = 12
  let y = 16
  doc.setFont('helvetica', 'bold').setFontSize(15).text(set.owner_name || 'Rental', W / 2, y, { align: 'center' })
  doc.setFont('helvetica', 'normal').setFontSize(9)
  for (const line of [set.owner_address, set.owner_phone ? `Phone: ${set.owner_phone}` : null].filter(Boolean) as string[]) {
    y += 5
    doc.text(doc.splitTextToSize(line, W - 2 * M), W / 2, y, { align: 'center' })
  }
  y += 8
  doc.setDrawColor(31, 95, 139).setLineWidth(0.6).line(M, y, W - M, y)
  y += 8
  doc.setFont('helvetica', 'bold').setFontSize(12).text('MOVE-OUT SETTLEMENT', W / 2, y, { align: 'center' })
  y += 8
  doc.setFontSize(9)
  const row = (label: string, value: string, bold = false, indent = 0) => {
    doc.setFont('helvetica', 'normal').text(label, M + indent, y)
    doc.setFont('helvetica', bold ? 'bold' : 'normal').text(value, W - M, y, { align: 'right' })
    y += 6
  }
  const rule = () => {
    doc.setDrawColor(200).setLineWidth(0.2).line(M, y - 3, W - M, y - 3)
    y += 2
  }
  row('Renter', renterName, true)
  row('Flat', `${s.flat_label}, ${s.building_name}`)
  row('Stayed', `${showDate(s.start_date)} to ${s.end_date ? showDate(s.end_date) : 'now'}`)
  if (s.end_meter_reading != null) row('Final meter reading', String(s.end_meter_reading))
  rule()

  row('Advance (security deposit) received', rs(s.advance_received), true)
  if (Number(s.advance_refunded)) row('Already returned', '- ' + rs(s.advance_refunded))
  rule()

  doc.setFont('helvetica', 'bold').text('Less: amounts due', M, y)
  y += 6
  if (unpaid.length === 0) row('Unpaid bills', 'none', false, 3)
  if (Number(s.bills_credit ?? 0) >= 0.5) row('Paid more than billed (returned)', '- ' + rs(s.bills_credit), false, 3)
  for (const b of unpaid) row(`Bill ${monthName(b.billing_month)} (total ${rs(b.total_amount)}, paid ${rs(b.paid_amount)})`, rs(b.balance), false, 3)
  for (const d of deductions) row(d.description, rs(d.amount), false, 3)
  rule()

  const net = Number(s.net_due)
  const settled = Math.abs(net) < 0.5
  y += 2
  doc.setFillColor(231, 241, 251).roundedRect(M, y - 5, W - 2 * M, 12, 2, 2, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(11)
  doc.text(settled ? 'Fully settled' : net < 0 ? 'Refund to renter' : 'Still to be paid by renter', M + 4, y + 2.5)
  doc.text(settled ? rs(0) : rs(Math.abs(net)), W - M - 4, y + 2.5, { align: 'right' })
  y += 16
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(110)
  doc.text(`Prepared on ${showDate(new Date().toISOString().slice(0, 10))}. Please check and reply if anything looks wrong.`, W / 2, y, { align: 'center' })
  return doc
}

export function settlementMessage(s: Settlement, renterName: string) {
  const net = Number(s.net_due)
  const what =
    Math.abs(net) < 0.5
      ? 'Everything is settled.'
      : net < 0
        ? `${rs(-net)} will be refunded to you.`
        : `${rs(net)} is still to be paid.`
  return `Hello ${renterName}, here is the move-out settlement for flat ${s.flat_label}, ${s.building_name}. Advance ${rs(s.advance_received)}. ${what} Thank you for staying with us.`
}

/** Build and send the settlement sheet, and log it under the renter. */
export async function sendSettlement(s: Settlement, renterName: string, phone: string | null, deductions: Deduction[], set: Settings) {
  const { data } = await supabase
    .from('bill_balances')
    .select('billing_month, total_amount, paid_amount, balance')
    .eq('tenancy_id', s.tenancy_id)
    .gt('balance', 0)
    .order('billing_month')
  const doc = buildSettlementPdf(s, renterName, (data as UnpaidBill[]) ?? [], deductions, set)
  const text = settlementMessage(s, renterName)
  const name = `Settlement-${s.building_name}-${s.flat_label}-${renterName}.pdf`.replace(/\s+/g, '-')
  const channel = await sharePdf(doc, name, text, phone)
  await logMessage({
    renter_id: s.renter_id,
    tenancy_id: s.tenancy_id,
    kind: 'other',
    channel,
    to_address: channel === 'whatsapp' ? phone : null,
    subject: 'Move-out settlement',
    body: text,
  })
}
