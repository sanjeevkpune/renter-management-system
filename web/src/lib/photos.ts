import { supabase } from './supabase'

const BUCKET = 'app-files'

/**
 * Shrink a phone photo to about 100–200 KB (longest side 1280 px, JPEG) so
 * the free 1 GB of storage lasts for years.
 */
export async function compressImage(file: File, maxSide = 1280, quality = 0.72): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Please pick a photo (JPG or PNG).')
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error('This photo format can’t be read here. Take the photo again or pick a JPG.')
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality))
  if (!blob) throw new Error('Could not process the photo.')
  return blob
}

/** Compress and upload a photo to the private bucket. Returns its path. */
export async function uploadPhoto(folder: string, file: File): Promise<string> {
  const blob = await compressImage(file)
  const path = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new Error(error.message)
  return path
}

export async function removePhoto(path: string | null | undefined) {
  if (path) await supabase.storage.from(BUCKET).remove([path])
}

/** A link to a private photo that works for 10 minutes. */
export async function photoUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600)
  if (error || !data) throw new Error(error?.message ?? 'Could not open the photo')
  return data.signedUrl
}

export async function openPhoto(path: string) {
  window.open(await photoUrl(path), '_blank', 'noopener')
}

export interface MeterRow {
  billing_month: string
  previous_reading: number | null
  current_reading: number | null
  units: number | null
  rate_per_unit: number | null
  electricity_amount: number | null
}

/** The last few months of meter readings for a tenancy, oldest first. */
export async function meterHistory(tenancyId: string, uptoMonth: string, count = 6): Promise<MeterRow[]> {
  const { data } = await supabase
    .from('bills')
    .select('billing_month, previous_reading, current_reading, units, rate_per_unit, electricity_amount')
    .eq('tenancy_id', tenancyId)
    .lte('billing_month', uptoMonth)
    .not('current_reading', 'is', null)
    .order('billing_month', { ascending: false })
    .limit(count)
  return ((data as MeterRow[]) ?? []).reverse()
}
