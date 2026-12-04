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
