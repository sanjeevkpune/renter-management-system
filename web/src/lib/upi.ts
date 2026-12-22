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

let cachedQr: { path: string; data: string } | null = null

/** The owner's own UPI QR code image (uploaded in Settings), as a data URL. */
export async function uploadedQrDataUrl(s: Settings): Promise<string | null> {
  const path = s.upi_qr_path
  if (!path) return null
  if (cachedQr?.path === path) return cachedQr.data
  const { supabase } = await import('./supabase')
  const { data, error } = await supabase.storage.from('app-files').download(path)
  if (error || !data) return null
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(data)
  })
  cachedQr = { path, data: url }
  return url
}

/** QR for a payment: one with the amount filled in (from the UPI ID), else the uploaded QR image. */
export async function paymentQr(s: Settings, amount: number, note: string): Promise<{ data: string; withAmount: boolean } | null> {
  const link = upiLink(s, amount, note)
  if (link) return { data: await upiQrDataUrl(link), withAmount: true }
  const img = await uploadedQrDataUrl(s)
  return img ? { data: img, withAmount: false } : null
}
