import type { jsPDF } from 'jspdf'
import { monthName } from './format'
import type { MeterRow } from './photos'

/**
 * A small table of the last few meter readings, so the renter can see how
 * the electricity units were worked out month by month. Returns the new y.
 */
export function drawMeterHistory(doc: jsPDF, y: number, rows: MeterRow[], M: number): number {
  if (rows.length < 1) return y
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const need = 12 + rows.length * 4.6
  if (y + need > H - 18) {
    doc.addPage()
    y = 16
  }
  doc.setDrawColor(200).setLineWidth(0.2).line(M, y, W - M, y)
  y += 5
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(0).text('Meter reading history', M, y)
  y += 5
  const cols = [M, M + 36, M + 58, M + 80, W - M]
  doc.setFont('helvetica', 'bold').setFontSize(7.5).setTextColor(90)
  doc.text('Month', cols[0], y)
  doc.text('Previous', cols[1], y)
  doc.text('Current', cols[2], y)
  doc.text('Units', cols[3], y)
  doc.text('Electricity', cols[4], y, { align: 'right' })
  doc.setFont('helvetica', 'normal').setTextColor(0)
  for (const r of rows) {
    y += 4.6
    doc.text(monthName(r.billing_month), cols[0], y)
    doc.text(String(r.previous_reading ?? '–'), cols[1], y)
    doc.text(String(r.current_reading ?? '–'), cols[2], y)
    doc.text(String(r.units ?? '–'), cols[3], y)
    doc.text(
      'Rs. ' + Number(r.electricity_amount ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      cols[4],
      y,
      { align: 'right' },
    )
  }
  return y + 6
}
