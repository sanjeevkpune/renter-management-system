import { Capacitor } from '@capacitor/core'
import { jsPDF } from 'jspdf'
import { MODE_LABEL, PURPOSE_LABEL, monthName, rupeesInWords, showDate } from './format'
import { openExternal, whatsAppLink } from './share'
import type { ReceiptDetails, Settings } from './supabase'
import { drawMeterHistory } from './pdfParts'
import { meterHistory, type MeterRow } from './photos'

// The PDF fonts have no ₹ sign, so receipts print "Rs.".
const rs = (n: number | null | undefined) =>
  'Rs. ' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function receiptTitle(r: ReceiptDetails) {
  return r.purpose === 'advance_refund' ? 'Payment Voucher' : 'Payment Receipt'
}

export function receiptFileName(r: ReceiptDetails) {
  return `${r.receipt_no.replace(/\//g, '-')}.pdf`
}

export function buildReceiptPdf(r: ReceiptDetails, s: Settings, history: MeterRow[] = []): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a5' })
  const W = doc.internal.pageSize.getWidth()
  const M = 12
  let y = 16

  doc.setFont('helvetica', 'bold').setFontSize(15)
  doc.text(s.owner_name || 'Rental Receipt', W / 2, y, { align: 'center' })
  doc.setFont('helvetica', 'normal').setFontSize(9)
  const head = [s.owner_address, s.owner_phone ? `Phone: ${s.owner_phone}` : null].filter(Boolean) as string[]
  head.forEach((line) => {
    y += 5
    doc.text(doc.splitTextToSize(line, W - 2 * M), W / 2, y, { align: 'center' })
  })
  y += 8
  doc.setDrawColor(31, 95, 139).setLineWidth(0.6).line(M, y, W - M, y)
  y += 8
  doc.setFont('helvetica', 'bold').setFontSize(12).text(receiptTitle(r).toUpperCase(), W / 2, y, { align: 'center' })
  y += 8

  doc.setFontSize(9)
  const row = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', 'normal').text(label, M, y)
    doc.setFont('helvetica', bold ? 'bold' : 'normal').text(value, W - M, y, { align: 'right' })
    y += 6
  }
  row('Receipt no.', r.receipt_no, true)
  row('Date', showDate(r.paid_on))
  row(r.purpose === 'advance_refund' ? 'Paid to' : 'Received from', r.renter_name, true)
  row('Flat', `${r.flat_label}, ${r.building_name}`)
  row('For', r.purpose === 'bill' ? `Rent & electricity, ${monthName(r.billing_month)}` : PURPOSE_LABEL[r.purpose])
  row('Payment mode', MODE_LABEL[r.mode] + (r.reference ? ` (Ref: ${r.reference})` : ''))

  if (r.purpose === 'bill' && r.billing_month) {
    y += 2
    doc.setDrawColor(200).setLineWidth(0.2).line(M, y - 3, W - M, y - 3)
    doc.setFont('helvetica', 'bold').text(`Bill for ${monthName(r.billing_month)}`, M, y + 2)
    y += 8
    row('Rent', rs(r.rent_amount))
    if (r.units != null && r.current_reading != null) {
      row(
        `Electricity: ${r.current_reading} - ${r.previous_reading} = ${r.units} units x ${rs(r.rate_per_unit)}`,
        rs(r.electricity_amount),
      )
    }
    if (r.other_amount) row(`Other${r.other_note ? ` (${r.other_note})` : ''}`, rs(r.other_amount))
    row('Bill total', rs(r.bill_total), true)
    row('Paid so far (incl. this receipt)', rs(r.bill_paid))
    const left = Number(r.bill_total ?? 0) - Number(r.bill_paid ?? 0)
    row('Balance due', rs(Math.max(left, 0)), left > 0)
  }

  y += 4
  doc.setFillColor(231, 241, 251).roundedRect(M, y - 5, W - 2 * M, 16, 2, 2, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(12)
  doc.text(`Amount ${r.purpose === 'advance_refund' ? 'paid' : 'received'}`, M + 4, y + 1)
  doc.text(rs(r.amount), W - M - 4, y + 1, { align: 'right' })
  doc.setFont('helvetica', 'italic').setFontSize(8)
  doc.text(rupeesInWords(Number(r.amount)), M + 4, y + 7)
  y += 20

  if (history.length > 1) y = drawMeterHistory(doc, y - 6, history, M) + 4

  if (r.notes) {
    doc.setFont('helvetica', 'normal').setFontSize(8)
    doc.text(doc.splitTextToSize(`Note: ${r.notes}`, W - 2 * M), M, y)
    y += 8
  }
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(110)
  doc.text('This is a computer generated receipt and does not need a signature.', W / 2, y + 6, { align: 'center' })
  if (s.receipt_footer) doc.text(s.receipt_footer, W / 2, y + 11, { align: 'center' })
  return doc
}

export function receiptMessage(r: ReceiptDetails) {
  const what = r.purpose === 'bill' ? `rent & electricity for ${monthName(r.billing_month)}` : PURPOSE_LABEL[r.purpose].toLowerCase()
  const verb = r.purpose === 'advance_refund' ? 'paid to you' : 'received'
  return `Hello ${r.renter_name}, ${rs(r.amount)} ${verb} for ${what} (flat ${r.flat_label}, ${r.building_name}) on ${showDate(r.paid_on)}. Receipt no. ${r.receipt_no}. Thank you.`
}

/** Meter history for a bill receipt (empty for other payments). */
async function historyFor(r: ReceiptDetails): Promise<MeterRow[]> {
  return r.purpose === 'bill' && r.billing_month ? meterHistory(r.tenancy_id, r.billing_month) : []
}

export async function downloadReceipt(r: ReceiptDetails, s: Settings) {
  buildReceiptPdf(r, s, await historyFor(r)).save(receiptFileName(r))
}

/**
 * Share the receipt PDF. In the Android app this opens the share sheet (pick
 * WhatsApp and the renter). In a browser that can share files it does the
 * same; otherwise it downloads the PDF and opens WhatsApp with a text message.
 */
export async function shareReceipt(r: ReceiptDetails, s: Settings) {
  const doc = buildReceiptPdf(r, s, await historyFor(r))
  const name = receiptFileName(r)
  const text = receiptMessage(r)

  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const data = doc.output('datauristring').split(',')[1]
    const file = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache })
    await Share.share({ title: name, text, files: [file.uri], dialogTitle: 'Send receipt' })
    return
  }

  const pdf = new File([doc.output('blob')], name, { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [pdf] })) {
    await navigator.share({ files: [pdf], text, title: name })
    return
  }
  doc.save(name)
  if (r.renter_whatsapp) openExternal(whatsAppLink(r.renter_whatsapp, text + ' (Receipt PDF attached separately.)'))
}
