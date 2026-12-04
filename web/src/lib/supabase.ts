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
}

export interface Flat {
  id: string
  building_id: string
  label: string
  status: 'vacant' | 'let' | 'owner_occupied' | 'inactive'
}
