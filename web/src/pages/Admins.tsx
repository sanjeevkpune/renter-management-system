import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { supabase, type Invite, type Profile, type Role } from '../lib/supabase'

const ROLE_LABEL: Record<Role, string> = { master_admin: 'Master admin', admin: 'Admin' }

export default function Admins() {
  const { isMaster, profile: me } = useAuth()
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [p, i] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at'),
      supabase.from('admin_invites').select('*').order('invited_at'),
    ])
    setError(p.error?.message ?? i.error?.message ?? null)
    setProfiles((p.data as Profile[]) ?? [])
    setInvites((i.data as Invite[]) ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function run(op: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await op
    setError(error?.message ?? null)
    await load()
  }

  async function invite(e: FormEvent) {
    e.preventDefault()
    await run(supabase.from('admin_invites').insert({ email: email.trim().toLowerCase(), role: 'admin' }))
    setEmail('')
  }

  const joined = new Set(profiles.map((p) => p.email))
  const pending = invites.filter((i) => !joined.has(i.email))

  return (
    <div>
      <h2>Admins</h2>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Status</th>
            {isMaster && <th />}
          </tr>
        </thead>
        <tbody>
          {profiles.map((p) => (
            <tr key={p.id}>
              <td>{p.full_name}</td>
              <td>{p.email}</td>
              <td>{ROLE_LABEL[p.role]}</td>
              <td>{p.active ? 'Active' : 'Blocked'}</td>
              {isMaster && (
                <td className="actions">
                  {p.id !== me?.id && p.role !== 'master_admin' && (
                    <>
                      <button className="secondary" onClick={() => run(supabase.from('profiles').update({ active: !p.active }).eq('id', p.id))}>
                        {p.active ? 'Block' : 'Unblock'}
                      </button>
                      <button
                        className="danger"
                        onClick={() =>
                          run(
                            supabase
                              .from('admin_invites')
                              .delete()
                              .eq('email', p.email)
                              .then(() => supabase.from('profiles').delete().eq('id', p.id)),
                          )
                        }
                      >
                        Remove
                      </button>
                    </>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {isMaster ? (
        <>
          <h3>Invite a family member</h3>
          <form className="inline" onSubmit={invite}>
            <input type="email" required placeholder="their email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button>Invite as admin</button>
          </form>
          <p className="muted">They can then log in with this email. Admins can manage everything except other admins.</p>
          {pending.length > 0 && (
            <>
              <h3>Invited, not logged in yet</h3>
              <ul className="plain">
                {pending.map((i) => (
                  <li key={i.email}>
                    {i.email}{' '}
                    <button className="link" onClick={() => run(supabase.from('admin_invites').delete().eq('email', i.email))}>
                      cancel
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      ) : (
        <p className="muted">Only the master admin can add or remove admins.</p>
      )}
    </div>
  )
}
