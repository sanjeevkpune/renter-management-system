import { supabase, type DocType, type RenterDocument } from './supabase'

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  id_proof: 'ID proof (Aadhaar, PAN, passport…)',
  address_proof: 'Address proof',
  employment: 'Employment proof (ID card, offer letter, salary slip)',
  agreement: 'Rent agreement',
  police_verification: 'Police verification',
  photo: 'Photo',
  other: 'Other',
}

export const DOC_TYPE_SHORT: Record<DocType, string> = {
  id_proof: 'ID proof',
  address_proof: 'Address proof',
  employment: 'Employment',
  agreement: 'Agreement',
  police_verification: 'Police verification',
  photo: 'Photo',
  other: 'Other',
}

export const DOC_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,application/pdf'
export const DOC_MAX_BYTES = 10 * 1024 * 1024

const BUCKET = 'renter-docs'

/** Upload a document to the private renter-docs bucket and list it under the renter. */
export async function uploadRenterDoc(renterId: string, file: File, docType: DocType, title: string | null) {
  if (file.size > DOC_MAX_BYTES) throw new Error(`${file.name} is larger than 10 MB.`)
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${renterId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`
  const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (up.error) throw new Error(up.error.message)
  const { error } = await supabase.from('renter_documents').insert({
    renter_id: renterId,
    doc_type: docType,
    title,
    file_path: path,
    file_name: file.name,
    mime_type: file.type || null,
    size_bytes: file.size,
  })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw new Error(error.message)
  }
}

/** A link that works for 10 minutes; the bucket itself is private. */
export async function docUrl(d: RenterDocument, download = false): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(d.file_path, 600, download ? { download: d.file_name } : undefined)
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file')
  return data.signedUrl
}

export async function deleteRenterDoc(d: RenterDocument) {
  const { error } = await supabase.storage.from(BUCKET).remove([d.file_path])
  if (error) throw new Error(error.message)
  const del = await supabase.from('renter_documents').delete().eq('id', d.id)
  if (del.error) throw new Error(del.error.message)
}

export const fileSize = (n: number | null) =>
  n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
