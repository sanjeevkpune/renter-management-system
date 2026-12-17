import { Capacitor } from '@capacitor/core'

// Free sharing through the phone's own WhatsApp / SMS apps: the app prepares
// the message and the admin taps Send. No paid messaging service needed.

/** Normalise an Indian mobile number to 91XXXXXXXXXX (digits only). */
export function toWhatsAppNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 10) return '91' + digits
  if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1)
  return digits
}

export function whatsAppLink(phone: string, text: string): string {
  return `https://wa.me/${toWhatsAppNumber(phone)}?text=${encodeURIComponent(text)}`
}

export function smsLink(phone: string, text: string): string {
  return `sms:+${toWhatsAppNumber(phone)}?body=${encodeURIComponent(text)}`
}

/** Where family members download the app; set VITE_APP_DOWNLOAD_URL in .env. */
export const appDownloadUrl = (import.meta.env.VITE_APP_DOWNLOAD_URL as string | undefined) ?? ''

export function inviteMessage(name: string | null, email: string): string {
  const lines = [
    `Hi${name ? ' ' + name : ''}, you have been added as an admin of our Rentals app.`,
    appDownloadUrl ? `Install the app: ${appDownloadUrl}` : 'I will send you the app to install.',
    `Log in with your email ${email}. You will get a 6-digit login code on that email.`,
  ]
  return lines.join('\n')
}

/**
 * Open a WhatsApp / SMS link. Inside the Android app the link is handed to
 * Android (which opens WhatsApp or Messages); on the website it opens a new tab.
 */
export function openExternal(url: string) {
  if (Capacitor.isNativePlatform() || url.startsWith('sms:')) window.location.href = url
  else window.open(url, '_blank', 'noopener')
}

/**
 * Share a PDF: the Android share sheet in the app, the browser's share sheet
 * where it can share files, else download it and open WhatsApp with the text.
 * Returns how it went out, for the message log.
 */
export async function sharePdf(
  doc: { output(type: 'blob'): Blob; output(type: 'datauristring'): string; save(name: string): unknown },
  name: string,
  text: string,
  phone: string | null,
): Promise<'share' | 'whatsapp'> {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const file = await Filesystem.writeFile({ path: name, data: doc.output('datauristring').split(',')[1]!, directory: Directory.Cache })
    await Share.share({ title: name, text, files: [file.uri], dialogTitle: 'Send' })
    return 'share'
  }
  const pdf = new File([doc.output('blob')], name, { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [pdf] })) {
    await navigator.share({ files: [pdf], text, title: name })
    return 'share'
  }
  doc.save(name)
  if (!phone) throw new Error('PDF downloaded. No WhatsApp number is saved for this renter, so send it yourself.')
  openExternal(whatsAppLink(phone, text + '\n(PDF attached separately.)'))
  return 'whatsapp'
}
