// Sends the messages queued in renter_messages (automatic reminders and
// receipts): by email through Gmail SMTP, and by WhatsApp through the
// WhatsApp Business Cloud API (Meta) once that is switched on in Settings.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   SMTP_USER  the Gmail address that sends the mails
//   SMTP_PASS  a Gmail "app password" for that account (not the normal password)
//   SMTP_HOST / SMTP_PORT  optional, default smtp.gmail.com / 465
//   WHATSAPP_TOKEN            permanent access token of the Meta system user
//   WHATSAPP_PHONE_NUMBER_ID  id of the business phone number in Meta
//   WHATSAPP_REMINDER_TEMPLATE / WHATSAPP_RECEIPT_TEMPLATE  optional, default
//     rent_reminder / payment_receipt;  WHATSAPP_TEMPLATE_LANG  default en
//   WHATSAPP_API_VERSION  optional, default v23.0
// It is called by the database (pg_net) right after a payment is saved, by the
// daily reminder job, and every 15 minutes while something is still queued.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { jsPDF } from 'npm:jspdf@4'
import QRCode from 'npm:qrcode@1.5.4'
import nodemailer from 'npm:nodemailer@6.9.16'

type Row = Record<string, any>
type Settings = Record<string, string | null>

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', online_gateway: 'Online' }
const PURPOSE: Record<string, string> = {
  bill: 'Rent & electricity',
  advance: 'Advance / deposit',
  advance_refund: 'Advance refund (paid back)',
  other: 'Other',
}
const rs = (n: unknown) => 'Rs. ' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inr = (n: unknown) => '₹' + Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
const monthName = (d?: string | null) =>
  d ? new Date(d.slice(0, 7) + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''
const showDate = (d?: string | null) =>
  d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)

function upiLink(s: Settings, amount: number, note: string): string | null {
  if (!s.upi_id) return null
  const p = new URLSearchParams({ pa: s.upi_id.trim(), pn: (s.owner_name || 'Rent').slice(0, 40), am: amount.toFixed(2), cu: 'INR', tn: note.slice(0, 50) })
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`
}

function rupeesInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
    'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]} ${ones[n % 10]}`.trim())
  const three = (n: number) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred ${two(n % 100)}`.trim() : two(n))
  const words = (n: number): string => {
    if (n === 0) return 'Zero'
    const parts: string[] = []
    const crore = Math.floor(n / 1e7), lakh = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1e3
    if (crore) parts.push(`${words(crore)} Crore`)
    if (lakh) parts.push(`${two(lakh)} Lakh`)
    if (th) parts.push(`${two(th)} Thousand`)
    if (rest) parts.push(three(rest))
    return parts.join(' ')
  }
  const r = Math.floor(amount), p = Math.round((amount - r) * 100)
  return `${words(r)} Rupees${p ? ` and ${two(p)} Paise` : ''} Only`
}

/** Same layout as the receipt PDF made in the app (web/src/lib/receipt.ts). */
function receiptPdf(r: Row, s: Settings): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a5', compress: true })
  const W = doc.internal.pageSize.getWidth()
  const M = 12
  let y = 16
  const title = r.purpose === 'advance_refund' ? 'Payment Voucher' : 'Payment Receipt'
  doc.setFont('helvetica', 'bold').setFontSize(15).text(s.owner_name || 'Rental Receipt', W / 2, y, { align: 'center' })
  doc.setFont('helvetica', 'normal').setFontSize(9)
  for (const line of [s.owner_address, s.owner_phone ? `Phone: ${s.owner_phone}` : null].filter(Boolean) as string[]) {
    y += 5
    doc.text(doc.splitTextToSize(line, W - 2 * M), W / 2, y, { align: 'center' })
  }
  y += 8
  doc.setDrawColor(31, 95, 139).setLineWidth(0.6).line(M, y, W - M, y)
  y += 8
  doc.setFont('helvetica', 'bold').setFontSize(12).text(title.toUpperCase(), W / 2, y, { align: 'center' })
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
  row('For', r.purpose === 'bill' ? `Rent & electricity, ${monthName(r.billing_month)}` : PURPOSE[r.purpose])
  row('Payment mode', MODE[r.mode] + (r.reference ? ` (Ref: ${r.reference})` : ''))
  if (r.purpose === 'bill' && r.billing_month) {
    y += 2
    doc.setDrawColor(200).setLineWidth(0.2).line(M, y - 3, W - M, y - 3)
    doc.setFont('helvetica', 'bold').text(`Bill for ${monthName(r.billing_month)}`, M, y + 2)
    y += 8
    row('Rent', rs(r.rent_amount))
    if (r.units != null && r.current_reading != null) {
      row(`Electricity: ${r.current_reading} - ${r.previous_reading} = ${r.units} units x ${rs(r.rate_per_unit)}`, rs(r.electricity_amount))
    }
    if (Number(r.other_amount)) row(`Other${r.other_note ? ` (${r.other_note})` : ''}`, rs(r.other_amount))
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
  doc.setFont('helvetica', 'italic').setFontSize(8).text(rupeesInWords(Number(r.amount)), M + 4, y + 7)
  y += 20
  if (r.notes) {
    doc.setFont('helvetica', 'normal').setFontSize(8).text(doc.splitTextToSize(`Note: ${r.notes}`, W - 2 * M), M, y)
    y += 8
  }
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(110)
  doc.text('This is a computer generated receipt and does not need a signature.', W / 2, y + 6, { align: 'center' })
  if (s.receipt_footer) doc.text(s.receipt_footer, W / 2, y + 11, { align: 'center' })
  return new Uint8Array(doc.output('arraybuffer'))
}

function layout(s: Settings, heading: string, inner: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f4fb;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#1e1b4b">
<div style="max-width:520px;margin:0 auto;padding:24px 14px">
<div style="background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;border-radius:16px 16px 0 0;padding:20px 22px">
<div style="font-size:13px;opacity:.85">${esc(s.owner_name || 'Rentals')}</div>
<div style="font-size:20px;font-weight:700;margin-top:4px">${esc(heading)}</div></div>
<div style="background:#fff;border-radius:0 0 16px 16px;padding:20px 22px;line-height:1.5">${inner}</div>
<p style="font-size:12px;color:#6b7280;text-align:center;margin-top:14px">${esc([s.owner_address, s.owner_phone].filter(Boolean).join(' · '))}</p>
</div></body></html>`
}

async function receiptMail(m: Row, s: Settings) {
  const { data: r, error } = await sb.from('receipt_details').select('*').eq('id', m.payment_id).single()
  if (error || !r) throw new Error('Receipt not found: ' + (error?.message ?? ''))
  const what = r.purpose === 'bill' ? `rent & electricity for ${monthName(r.billing_month)}` : PURPOSE[r.purpose].toLowerCase()
  const verb = r.purpose === 'advance_refund' ? 'paid to you' : 'received'
  const text = `Hello ${r.renter_name},\n\n${inr(r.amount)} ${verb} for ${what} (flat ${r.flat_label}, ${r.building_name}) on ${showDate(r.paid_on)}.\nReceipt no. ${r.receipt_no} is attached.\n\n${s.receipt_footer || 'Thank you.'}\n${s.owner_name || ''}`
  const subject = `Receipt ${r.receipt_no}: ${inr(r.amount)} ${verb}`
  const html = layout(
    s,
    r.purpose === 'advance_refund' ? 'Payment voucher' : 'Payment received, thank you',
    `<p>Hello ${esc(r.renter_name)},</p>
<p style="font-size:28px;font-weight:800;margin:6px 0">${esc(inr(r.amount))}</p>
<p>${esc(verb)} for ${esc(what)}<br>Flat ${esc(r.flat_label)}, ${esc(r.building_name)} · ${esc(showDate(r.paid_on))} · ${esc(MODE[r.mode])}</p>
<p style="background:#eef2ff;border-radius:10px;padding:10px 12px">Receipt no. <b>${esc(r.receipt_no)}</b> (PDF attached)</p>
<p>${esc(s.receipt_footer || 'Thank you.')}</p>`,
  )
  return {
    subject,
    text,
    html,
    attachments: [{ filename: `${String(r.receipt_no).replace(/\//g, '-')}.pdf`, content: receiptPdf(r, s), contentType: 'application/pdf' }],
  }
}

/** What a renter owes now: unpaid bills, plus this month's rent if no bill is made yet. */
async function reminderInfo(m: Row, s: Settings) {
  const { data: t, error } = await sb
    .from('tenancies')
    .select('id, start_date, monthly_rent, due_day, renters(full_name), flats(label, buildings(name))')
    .eq('id', m.tenancy_id)
    .single()
  if (error || !t) throw new Error('Tenancy not found: ' + (error?.message ?? ''))
  const today = todayIST()
  const month = today.slice(0, 7) + '-01'
  const { data: bills } = await sb
    .from('bill_balances')
    .select('billing_month, total_amount, paid_amount, balance, due_date')
    .eq('tenancy_id', t.id)
    .gt('balance', 0)
    .order('billing_month')
  const lines: { label: string; amount: number }[] = (bills ?? []).map((b: Row) => ({
    label: `${monthName(b.billing_month)} (due ${showDate(b.due_date)})${Number(b.paid_amount) ? `, ${inr(b.paid_amount)} already paid` : ''}`,
    amount: Number(b.balance),
  }))
  const hasThisMonth = (bills ?? []).some((b: Row) => b.billing_month === month)
  if (!hasThisMonth && t.start_date < month) {
    const { count } = await sb.from('bills').select('id', { count: 'exact', head: true }).eq('tenancy_id', t.id).eq('billing_month', month)
    if (!count) lines.push({ label: `Rent for ${monthName(month)} (electricity bill to follow)`, amount: Number(t.monthly_rent) })
  }
  const total = lines.reduce((a, l) => a + l.amount, 0)
  if (total <= 0) return null // paid in the meantime
  const name = (t as Row).renters.full_name
  const flat = `flat ${(t as Row).flats.label}, ${(t as Row).flats.buildings.name}`
  const link = upiLink(s, total, `Rent ${monthName(month)} flat ${(t as Row).flats.label}`)
  let qr: { bytes: Uint8Array; type: string } | null = null
  if (link) {
    qr = { bytes: new Uint8Array(await QRCode.toBuffer(link, { margin: 1, width: 360, errorCorrectionLevel: 'M' })), type: 'image/png' }
  } else if (s.upi_qr_path) {
    const { data } = await sb.storage.from('app-files').download(s.upi_qr_path)
    if (data) qr = { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type || 'image/png' }
  }
  return { name, flat, lines, total, link, qr, month, firstDue: (bills ?? [])[0]?.due_date as string | undefined }
}

async function reminderMail(m: Row, s: Settings) {
  const info = await reminderInfo(m, s)
  if (!info) return null
  const { name, flat, lines, total, link, qr } = info
  const attachments: Row[] = []
  let qrHtml = ''
  if (qr) attachments.push({ filename: 'upi-qr.png', content: qr.bytes, cid: 'upiqr', contentType: qr.type })
  if (attachments.length) {
    qrHtml = `<div style="text-align:center;margin:16px 0"><img src="cid:upiqr" width="200" height="200" alt="UPI QR code" style="border:1px solid #e5e7eb;border-radius:12px"><div style="font-size:13px;color:#6b7280">Scan with any UPI app${link ? ` to pay ${esc(inr(total))}` : ''}</div></div>`
  }
  const payBtn = link
    ? `<p style="text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">Pay ${esc(inr(total))} by UPI</a><br><span style="font-size:12px;color:#6b7280">Opens GPay / PhonePe / Paytm on your phone</span></p>`
    : ''
  const upiText = s.upi_id ? `UPI ID: ${s.upi_id}${s.owner_name ? ` (${s.owner_name})` : ''}` : ''
  const text = [
    `Hello ${name},`,
    '',
    `This is a reminder that ${inr(total)} for ${flat} is still pending:`,
    ...lines.map((l) => `- ${l.label}: ${inr(l.amount)}`),
    '',
    link ? `Pay by UPI: ${link}` : '',
    upiText,
    'You can also pay by cash or bank transfer. Please ignore this if you have already paid.',
    '',
    s.owner_name || '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')
  const html = layout(
    s,
    `Rent reminder: ${inr(total)} pending`,
    `<p>Hello ${esc(name)},</p><p>This is a reminder that <b>${esc(inr(total))}</b> for ${esc(flat)} is still pending:</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${lines
      .map((l) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(l.label)}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right;font-weight:600">${esc(inr(l.amount))}</td></tr>`)
      .join('')}<tr><td style="padding:8px 0;font-weight:700">Total</td><td style="padding:8px 0;text-align:right;font-weight:800">${esc(inr(total))}</td></tr></table>
${payBtn}${qrHtml}${upiText ? `<p style="text-align:center;font-size:14px">${esc(upiText)}</p>` : ''}
<p style="font-size:13px;color:#6b7280">You can also pay by cash or bank transfer. Please ignore this if you have already paid.</p>`,
  )
  return { subject: `Rent reminder: ${inr(total)} pending for ${flat}`, text, html, attachments }
}

// ---------------------------------------------------------------------------
// WhatsApp Business Cloud API (Meta). Business-initiated messages must use
// templates approved by Meta; see README "Automatic WhatsApp".
// ---------------------------------------------------------------------------
const WA_TOKEN = Deno.env.get('WHATSAPP_TOKEN')
const WA_PHONE_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
const WA_VERSION = Deno.env.get('WHATSAPP_API_VERSION') ?? 'v23.0'
const WA_LANG = Deno.env.get('WHATSAPP_TEMPLATE_LANG') ?? 'en'
const WA_REMINDER = Deno.env.get('WHATSAPP_REMINDER_TEMPLATE') ?? 'rent_reminder'
const WA_RECEIPT = Deno.env.get('WHATSAPP_RECEIPT_TEMPLATE') ?? 'payment_receipt'
const waReady = () => Boolean(WA_TOKEN && WA_PHONE_ID)

/** Indian mobile number to 91XXXXXXXXXX. */
function waNumber(phone: string) {
  const d = phone.replace(/\D/g, '')
  if (d.length === 10) return '91' + d
  if (d.length === 11 && d.startsWith('0')) return '91' + d.slice(1)
  return d
}

// Template parameters may not contain new lines, tabs or more than 4 spaces.
const param = (t: string) => ({ type: 'text', text: t.replace(/\s+/g, ' ').trim().slice(0, 900) || '-' })

async function waUpload(bytes: Uint8Array, type: string, filename: string): Promise<string> {
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', type)
  form.append('file', new Blob([new Uint8Array(bytes)], { type }), filename)
  const res = await fetch(`https://graph.facebook.com/${WA_VERSION}/${WA_PHONE_ID}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN}` },
    body: form,
  })
  const json = await res.json()
  if (!res.ok || !json.id) throw new Error('WhatsApp upload failed: ' + (json.error?.message ?? res.status))
  return json.id
}

async function waTemplate(to: string, name: string, components: Row[]) {
  const res = await fetch(`https://graph.facebook.com/${WA_VERSION}/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: waNumber(to), type: 'template', template: { name, language: { code: WA_LANG }, components } }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error('WhatsApp: ' + (json.error?.error_data?.details ?? json.error?.message ?? res.status))
  return json.messages?.[0]?.id as string | undefined
}

/** Sends one queued WhatsApp message. Returns the text that was sent, or null if nothing was due. */
async function sendWhatsApp(m: Row, s: Settings): Promise<{ subject: string; text: string } | null> {
  if (m.kind === 'receipt') {
    const { data: r, error } = await sb.from('receipt_details').select('*').eq('id', m.payment_id).single()
    if (error || !r) throw new Error('Receipt not found: ' + (error?.message ?? ''))
    const what = r.purpose === 'bill' ? `rent and electricity for ${monthName(r.billing_month)}` : PURPOSE[r.purpose].toLowerCase()
    const file = `${String(r.receipt_no).replace(/\//g, '-')}.pdf`
    const media = await waUpload(receiptPdf(r, s), 'application/pdf', file)
    const p = [r.renter_name, inr(r.amount), `${what} (flat ${r.flat_label}, ${r.building_name})`, showDate(r.paid_on), r.receipt_no]
    await waTemplate(m.to_address, WA_RECEIPT, [
      { type: 'header', parameters: [{ type: 'document', document: { id: media, filename: file } }] },
      { type: 'body', parameters: p.map(param) },
    ])
    return {
      subject: `WhatsApp template ${WA_RECEIPT} with ${file}`,
      text: `Hello ${p[0]}, we have received ${p[1]} for ${p[2]} on ${p[3]}. Receipt no. ${p[4]} is attached. Thank you.`,
    }
  }
  const info = await reminderInfo(m, s)
  if (!info) return null
  if (!info.qr) throw new Error('Add your UPI ID or QR code in Settings: the WhatsApp reminder shows it as a picture.')
  const media = await waUpload(info.qr.bytes, info.qr.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 'upi-qr.png')
  const what = info.lines.length === 1 ? info.lines[0].label : info.lines.map((l) => `${l.label}: ${inr(l.amount)}`).join('; ')
  const p = [info.name, inr(info.total), info.flat, what, s.upi_id || 'the QR code above']
  await waTemplate(m.to_address, WA_REMINDER, [
    { type: 'header', parameters: [{ type: 'image', image: { id: media } }] },
    { type: 'body', parameters: p.map(param) },
  ])
  return {
    subject: `WhatsApp template ${WA_REMINDER} with UPI QR`,
    text: `Hello ${p[0]}, a reminder that ${p[1]} for ${p[2]} is pending (${p[3]}). Please pay by UPI to ${p[4]} by scanning the QR code above, or by cash or bank transfer. Please ignore if already paid.`,
  }
}

const DEMO = /@(example\.(com|org|net)|[^@]+\.(test|invalid|example))$/i

Deno.serve(async (req) => {
  // The app asks {check: true} to show in Settings what is set up (never the values).
  const body = await req.json().catch(() => ({}))
  if (body?.check) {
    return Response.json({ email: Boolean(Deno.env.get('SMTP_USER') && Deno.env.get('SMTP_PASS')), whatsapp: waReady() })
  }
  const { data: queued, error } = await sb
    .from('renter_messages')
    .select('id')
    .eq('status', 'queued')
    .in('channel', ['email', 'whatsapp'])
    .order('created_at')
    .limit(25)
  if (error) return Response.json({ error: error.message }, { status: 500 })
  if (!queued?.length) return Response.json({ sent: 0 })

  // Claim the rows so two runs never send the same mail twice.
  const { data: rows } = await sb
    .from('renter_messages')
    .update({ status: 'sending', sent_at: new Date().toISOString() })
    .in('id', queued.map((q) => q.id))
    .eq('status', 'queued')
    .select('*')

  const { data: settingRows } = await sb.from('app_settings').select('key, value')
  const s: Settings = Object.fromEntries((settingRows ?? []).map((r: Row) => [r.key, r.value]))
  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  const transport =
    user && pass
      ? nodemailer.createTransport({
          host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com',
          port: Number(Deno.env.get('SMTP_PORT') ?? 465),
          secure: true,
          auth: { user, pass },
        })
      : null

  const result = { sent: 0, failed: 0, skipped: 0 }
  for (const m of rows ?? []) {
    const done = (status: string, patch: Row = {}) =>
      sb.from('renter_messages').update({ status, sent_at: new Date().toISOString(), ...patch }).eq('id', m.id)
    try {
      if (!m.to_address) {
        await done('skipped', { error: m.channel === 'whatsapp' ? 'No WhatsApp number' : 'No email address' })
        result.skipped++
        continue
      }
      if (m.channel === 'whatsapp') {
        if (/^\+?(91)?555/.test(m.to_address.replace(/\D/g, ''))) {
          await done('skipped', { error: 'Demo number, not sent' })
          result.skipped++
          continue
        }
        if (!waReady()) {
          await done('failed', { error: 'Automatic WhatsApp is not set up yet: add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Supabase Edge Function secrets.' })
          result.failed++
          continue
        }
        const sent = await sendWhatsApp(m, s)
        if (!sent) {
          await done('skipped', { error: 'Already paid' })
          result.skipped++
        } else {
          await done('sent', { subject: sent.subject, body: sent.text, error: null })
          result.sent++
        }
        continue
      }
      if (DEMO.test(m.to_address)) {
        await done('skipped', { error: 'Demo address, not sent' })
        result.skipped++
        continue
      }
      const mail = m.kind === 'receipt' ? await receiptMail(m, s) : await reminderMail(m, s)
      if (!mail) {
        await done('skipped', { error: 'Already paid' })
        result.skipped++
        continue
      }
      if (!transport) {
        await done('failed', { subject: mail.subject, body: mail.text, error: 'Email is not set up yet: add SMTP_USER and SMTP_PASS in Supabase Edge Function secrets.' })
        result.failed++
        continue
      }
      await transport.sendMail({
        from: { name: s.owner_name || 'Rentals', address: user! },
        to: m.to_address,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        attachments: mail.attachments,
      })
      await done('sent', { subject: mail.subject, body: mail.text, error: null })
      result.sent++
    } catch (e) {
      await done('failed', { error: String((e as Error).message ?? e).slice(0, 500) })
      result.failed++
    }
  }
  return Response.json(result)
})
