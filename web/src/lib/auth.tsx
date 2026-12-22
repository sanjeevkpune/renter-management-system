import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase, type Profile } from './supabase'

interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  error: string | null
  isMaster: boolean
  /** Master admin, or an admin given full rights: can manage other admins. */
  isFull: boolean
  retry: () => void
  /** Show a change to your own profile (e.g. your name) without reloading. */
  patchProfile: (p: Partial<Profile>) => void
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading((still) => {
        if (still) setError('Could not check your login within 15 seconds. Check your internet connection and try again.')
        return false
      })
    }, 15000)
    supabase.auth
      .getSession()
      .finally(() => clearTimeout(timer))
      .then(({ data, error }) => {
        if (error) setError(`Login check failed: ${error.message}`)
        setSession(data.session)
        if (!data.session) setLoading(false)
      })
      .catch((e) => {
        setError(`Login check failed: ${(e as Error).message}`)
        setLoading(false)
      })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => {
      clearTimeout(timer)
      sub.subscription.unsubscribe()
    }
  }, [])

  // Reload the profile only when the logged-in person changes (not on every token refresh).
  const userId = session?.user.id ?? null

  useEffect(() => {
    if (!userId) {
      setProfile(null)
      return
    }
    let live = true
    setLoading(true)
    setError(null)
    // Never sit on "Loading…" forever: after 15 seconds show what is wrong.
    const timer = setTimeout(() => {
      if (!live) return
      setError('The database did not answer within 15 seconds. Check your internet connection, and that the Supabase project is not paused.')
      setLoading(false)
    }, 15000)
    loadProfile(userId)
      .then((p) => {
        if (!live) return
        setProfile(p)
      })
      .catch((e) => {
        console.error('Loading your admin profile failed', e)
        if (live) setError((e as Error).message)
      })
      .finally(() => {
        clearTimeout(timer)
        if (live) setLoading(false)
      })
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [userId, attempt])

  const value: AuthState = {
    session,
    profile,
    loading,
    error,
    retry: () => setAttempt((n) => n + 1),
    patchProfile: (p) => setProfile((old) => (old ? { ...old, ...p } : old)),
    isMaster: profile?.role === 'master_admin' && profile.active,
    isFull: Boolean(profile?.active && (profile.role === 'master_admin' || profile.full_access)),
    signOut: async () => {
      await supabase.auth.signOut()
    },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

async function loadProfile(userId: string): Promise<Profile | null> {
  const load = () => supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  let { data, error } = await load()
  if (error) throw new Error(`Could not read your admin profile: ${error.message}`)
  if (!data) {
    // Re-invited after being removed: recreate the profile from the invite.
    const claim = await supabase.rpc('claim_invite')
    if (claim.error) console.warn('claim_invite failed', claim.error)
    ;({ data, error } = await load())
    if (error) throw new Error(`Could not read your admin profile: ${error.message}`)
  }
  return (data as Profile | null) ?? null
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
