import { Capacitor } from '@capacitor/core'
import { jsPDF } from 'jspdf'
import { monthName, showDate } from './format'
import { openExternal, smsLink, whatsAppLink } from './share'
import { supabase, type Settings, type SheetRow } from './supabase'
import { upiLink, upiQrDataUrl } from './upi'

const rs = (n: number | null | undefined) =>
  'Rs. ' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const inrText = (n: number | null | undefined) => '₹' + Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })

const due = (r: SheetRow) => Number(r.balance ?? r.total_amount ?? 0)
const note = (r: SheetRow) => `Rent ${monthName(r.due_date)} flat ${r.flat_label}`

export function billMessage(r: SheetRow, s: Settings): string {
  const lines = [
    `Hello ${r.renter_name},`,
    `Your bill for ${monthName(r.due_date)} (flat ${r.flat_label}, ${r.building_name}):`,
    `Rent: ${inrText(r.rent_amount)}`,
  ]
  if (r.units != null && r.current_reading != null) {
    lines.push(`Electricity: ${r.current_reading} - ${r.previous_reading} = ${r.units} units x ${inrText(r.rate_per_unit)} = ${inrText(r.electricity_amount)}`)
  }
  if (r.other_amount) lines.push(`Other: ${inrText(r.other_amount)}`)
  lines.push(`Total: ${inrText(r.total_amount)}`)
  if (Number(r.paid_amount)) lines.push(`Already paid: ${inrText(r.paid_amount)}. Balance: ${inrText(due(r))}`)
  lines.push(`Please pay by ${showDate(r.due_date)}.`)
  lines.push(...payLines(s))
  return lines.join('\n')
}

export function reminderMessage(r: SheetRow, s: Settings): string {
  const late = r.status === 'overdue'
  return [
    `Hello ${r.renter_name}, ${late ? 'a gentle reminder that' : 'this is a reminder that'} ${inrText(due(r))} for ${monthName(r.due_date)} (flat ${r.flat_label}, ${r.building_name}) ${late ? `was due on ${showDate(r.due_date)}` : `is due by ${showDate(r.due_date)}`}.`,
    ...payLines(s),
    'Please ignore if already paid. Thank you.',
  ].join('\n')
}

function payLines(s: Settings): string[] {
  const lines: string[] = []
  if (s.upi_id) lines.push(`Pay by UPI to: ${s.upi_id}${s.owner_name ? ` (${s.owner_name})` : ''}`)
  lines.push('You can also pay by cash or bank transfer.')
  return lines
}

export async function buildBillPdf(r: SheetRow, s: Settings): Promise<jsPDF> {
  const doc = new jsPDF({ unit: 'mm', format: 'a5' })
  const W = doc.internal.pageSize.getWidth()
  const M = 12
  let y = 16
  doc.setFont('helvetica', 'bold').setFontSize(15).text(s.owner_name || 'Rent Bill', W / 2, y, { align: 'center' })
  doc.setFont('helvetica', 'normal').setFontSize(9)
  for (const line of [s.owner_address, s.owner_phone ? `Phone: ${s.owner_phone}` : null].filter(Boolean) as string[]) {
    y += 5
    doc.text(line, W / 2, y, { align: 'center' })
  }
  y += 8
  doc.setDrawColor(31, 95, 139).setLineWidth(0.6).line(M, y, W - M, y)
  y += 8
  doc.setFont('helvetica', 'bold').setFontSize(12).text(`BILL FOR ${monthName(r.due_date).toUpperCase()}`, W / 2, y, { align: 'center' })
  y += 8
  doc.setFontSize(9)
  const row = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', 'normal').text(label, M, y)
    doc.setFont('helvetica', bold ? 'bold' : 'normal').text(value, W - M, y, { align: 'right' })
    y += 6
  }
  row('Renter', r.renter_name, true)
  row('Flat', `${r.flat_label}, ${r.building_name}`)
  row('Due by', showDate(r.due_date), true)
  y += 2
  row('Rent', rs(r.rent_amount))
  if (r.units != null && r.current_reading != null) {
    row(`Electricity: ${r.current_reading} - ${r.previous_reading} = ${r.units} units x ${rs(r.rate_per_unit)}`, rs(r.electricity_amount))
  }
  if (r.other_amount) row('Other charges', rs(r.other_amount))
  row('Total', rs(r.total_amount), true)
  if (Number(r.paid_amount)) {
    row('Already paid', rs(r.paid_amount))
    row('Balance to pay', rs(due(r)), true)
  }

  const link = upiLink(s, due(r), note(r))
  if (link && due(r) > 0) {
    y += 4
    const qr = await upiQrDataUrl(link)
    const size = 46
    doc.addImage(qr, 'PNG', (W - size) / 2, y, size, size)
    y += size + 5
    doc.setFont('helvetica', 'bold').setFontSize(10).text(`Scan with any UPI app to pay ${rs(due(r))}`, W / 2, y, { align: 'center' })
    y += 5
    doc.setFont('helvetica', 'normal').setFontSize(9).text(`UPI ID: ${s.upi_id}`, W / 2, y, { align: 'center' })
  }
  return doc
}

async function logMessage(r: SheetRow, kind: 'bill' | 'reminder', channel: 'whatsapp' | 'sms' | 'other') {
  if (r.bill_id) await supabase.from('bill_messages').insert({ bill_id: r.bill_id, kind, channel })
}

/** Send the bill PDF (with UPI QR code) through the share sheet, or as WhatsApp text. */
export async function sendBill(r: SheetRow, s: Settings) {
  const text = billMessage(r, s)
  const doc = await buildBillPdf(r, s)
  const name = `Bill-${r.due_date?.slice(0, 7)}-${r.building_name}-${r.flat_label}.pdf`.replace(/\s+/g, '-')
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const file = await Filesystem.writeFile({ path: name, data: doc.output('datauristring').split(',')[1], directory: Directory.Cache })
    await Share.share({ title: name, text, files: [file.uri], dialogTitle: 'Send bill' })
    await logMessage(r, 'bill', 'other')
    return
  }
  const pdf = new File([doc.output('blob')], name, { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [pdf] })) {
    await navigator.share({ files: [pdf], text, title: name })
    await logMessage(r, 'bill', 'other')
    return
  }
  if (!r.renter_whatsapp) throw new Error('No WhatsApp number saved for this renter.')
  openExternal(whatsAppLink(r.renter_whatsapp, text))
  await logMessage(r, 'bill', 'whatsapp')
}

export async function sendReminder(r: SheetRow, s: Settings, channel: 'whatsapp' | 'sms' = 'whatsapp') {
  if (!r.renter_whatsapp) throw new Error('No phone number saved for this renter.')
  const text = reminderMessage(r, s)
  openExternal(channel === 'sms' ? smsLink(r.renter_whatsapp, text) : whatsAppLink(r.renter_whatsapp, text))
  await logMessage(r, 'reminder', channel)
}
