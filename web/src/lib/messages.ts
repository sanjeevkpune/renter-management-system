import { supabase, type MessageChannel, type MessageKind, type RenterMessage } from './supabase'

export const KIND_LABEL: Record<MessageKind, string> = {
  bill: 'Bill',
  reminder: 'Payment reminder',
  receipt: 'Receipt',
  other: 'Message',
}

export const CHANNEL_LABEL: Record<MessageChannel, string> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
  share: 'Shared (PDF)',
  other: 'Other',
}

export const STATUS_LABEL: Record<RenterMessage['status'], string> = {
  queued: 'Waiting to send',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Not sent',
  skipped: 'Skipped',
}

/**
 * Note in the renter's message history that a bill, reminder or receipt was
 * sent. WhatsApp / SMS messages are sent by the admin from their own phone, so
 * "sent" here means the app opened WhatsApp with the message ready.
 */
export async function logMessage(m: {
  renter_id: string
  tenancy_id?: string | null
  bill_id?: string | null
  payment_id?: string | null
  kind: MessageKind
  channel: MessageChannel
  to_address?: string | null
  subject?: string | null
  body?: string | null
}) {
  const { error } = await supabase.from('renter_messages').insert({ ...m, status: 'sent', sent_at: new Date().toISOString() })
  if (error) console.warn('Could not save the message in the history', error)
}

/** Queue an email (receipt or reminder) and ask the server to send it now. */
export async function queueEmail(m: {
  renter_id: string
  tenancy_id: string
  to_address: string
  kind: 'receipt' | 'reminder'
  bill_id?: string | null
  payment_id?: string | null
}) {
  const { error } = await supabase.from('renter_messages').insert({ ...m, channel: 'email', status: 'queued' })
  if (error) throw new Error(error.message)
  await supabase.rpc('flush_outbox')
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
