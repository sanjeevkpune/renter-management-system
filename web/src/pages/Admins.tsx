import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { inviteMessage, openExternal, smsLink, whatsAppLink } from '../lib/share'
import { supabase, type Invite, type Profile, type Role } from '../lib/supabase'

const ROLE_LABEL: Record<Role, string> = { master_admin: 'Master admin', admin: 'Admin' }

export default function Admins() {
  const { isMaster, profile: me } = useAuth()
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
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
    const row = { email: email.trim().toLowerCase(), role: 'admin' as Role, full_name: name.trim() || null, phone: phone.trim() || null }
    const { error } = await supabase.from('admin_invites').insert(row)
    setError(error?.message ?? null)
    await load()
    if (!error) {
      setEmail('')
      setName('')
      setPhone('')
      // Open WhatsApp straight away with the invite ready to send.
      if (row.phone) openExternal(whatsAppLink(row.phone, inviteMessage(row.full_name, row.email)))
    }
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
          <form onSubmit={invite}>
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Mobile number (for WhatsApp / SMS)
              <input type="tel" inputMode="tel" placeholder="98xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label>
              Email (they log in with this)
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button>Invite and send on WhatsApp</button>
          </form>
          <p className="muted">
            WhatsApp opens with the invite ready; just tap Send. Admins can manage everything except other admins.
          </p>
          {pending.length > 0 && (
            <>
              <h3>Invited, not logged in yet</h3>
              <ul className="plain">
                {pending.map((i) => (
                  <li key={i.email}>
                    {i.full_name ? `${i.full_name} (${i.email})` : i.email}{' '}
                    {i.phone && (
                      <>
                        <button className="link" onClick={() => openExternal(whatsAppLink(i.phone!, inviteMessage(i.full_name, i.email)))}>
                          WhatsApp
                        </button>{' '}
                        <button className="link" onClick={() => openExternal(smsLink(i.phone!, inviteMessage(i.full_name, i.email)))}>
                          SMS
                        </button>{' '}
                      </>
                    )}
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
