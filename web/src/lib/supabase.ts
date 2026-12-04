import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing-key')

export type Role = 'master_admin' | 'admin'

export interface Profile {
  id: string
  email: string
  full_name: string | null
  role: Role
  active: boolean
  created_at: string
}

export interface Invite {
  email: string
  role: Role
  full_name: string | null
  phone: string | null
  invited_at: string
}

export interface Building {
  id: string
  name: string
  address: string | null
  status: 'active' | 'sold' | 'inactive'
  sold_on: string | null
  notes: string | null
}

export type FlatStatus = 'vacant' | 'let' | 'owner_occupied' | 'inactive'

export interface Flat {
  id: string
  building_id: string
  label: string
  floor: string | null
  status: FlatStatus
  meter_number: string | null
  notes: string | null
}

/** A flat with its current renter (from the flat_overview view). */
export interface FlatOverview extends Flat {
  building_name: string
  tenancy_id: string | null
  start_date: string | null
  monthly_rent: number | null
  advance_amount: number | null
  due_day: number | null
  renter_id: string | null
  renter_name: string | null
  renter_phone: string | null
  renter_whatsapp: string | null
}

export interface Renter {
  id: string
  full_name: string
  phone: string | null
  whatsapp: string | null
  email: string | null
  id_proof: string | null
  notes: string | null
}

export interface Tenancy {
  id: string
  flat_id: string
  renter_id: string
  start_date: string
  end_date: string | null
  monthly_rent: number
  advance_amount: number
  start_meter_reading: number
  end_meter_reading: number | null
  due_day: number
  notes: string | null
}

export interface ElectricityRate {
  id: string
  building_id: string
  rate_per_unit: number
  effective_from: string
}

export type PaymentMode = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'online_gateway'
export type PaymentPurpose = 'bill' | 'advance' | 'advance_refund' | 'other'

/** One row of the monthly bills sheet (month_sheet function). */
export interface SheetRow {
  tenancy_id: string
  building_id: string
  building_name: string
  flat_id: string
  flat_label: string
  renter_id: string
  renter_name: string
  renter_whatsapp: string | null
  monthly_rent: number
  due_day: number
  previous_reading: number
  rate_per_unit: number | null
  bill_id: string | null
  current_reading: number | null
  units: number | null
  rent_amount: number | null
  electricity_amount: number | null
  other_amount: number | null
  total_amount: number | null
  paid_amount: number | null
  balance: number | null
  status: 'paid' | 'partly_paid' | 'due' | 'overdue' | null
  due_date: string | null
}

export interface ReceiptDetails {
  id: string
  receipt_no: string
  amount: number
  mode: PaymentMode
  purpose: PaymentPurpose
  paid_on: string
  reference: string | null
  notes: string | null
  tenancy_id: string
  bill_id: string | null
  renter_name: string
  renter_whatsapp: string | null
  flat_label: string
  building_name: string
  building_address: string | null
  building_id: string
  billing_month: string | null
  rent_amount: number | null
  previous_reading: number | null
  current_reading: number | null
  units: number | null
  rate_per_unit: number | null
  electricity_amount: number | null
  other_amount: number | null
  other_note: string | null
  bill_total: number | null
  bill_paid: number | null
  recorded_by_name: string | null
}

export type Settings = Record<string, string | null>

export async function loadSettings(): Promise<Settings> {
  const { data } = await supabase.from('app_settings').select('key, value')
  return Object.fromEntries((data ?? []).map((r: { key: string; value: string | null }) => [r.key, r.value]))
}
