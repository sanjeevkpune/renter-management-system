import QRCode from 'qrcode'
import type { Settings } from './supabase'

/**
 * A standard UPI payment link. Any UPI app (GPay, PhonePe, Paytm, BHIM)
 * opens it with the amount and note filled in. Money goes straight to the
 * owner's UPI ID: no gateway, no fees.
 */
export function upiLink(s: Settings, amount: number, note: string): string | null {
  if (!s.upi_id) return null
  const params = new URLSearchParams({
    pa: s.upi_id.trim(),
    pn: (s.owner_name || 'Rent').slice(0, 40),
    am: Number(amount).toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 50),
  })
  return `upi://pay?${params.toString().replace(/\+/g, '%20')}`
}

export async function upiQrDataUrl(link: string): Promise<string> {
  return QRCode.toDataURL(link, { margin: 1, width: 360, errorCorrectionLevel: 'M' })
}
