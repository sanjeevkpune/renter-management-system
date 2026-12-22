import { useCallback, useEffect, useState, type FormEvent } from 'react'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { Avatar, PageHeader, Section } from '../components/ui'
import { useAuth } from '../lib/auth'
import { inviteMessage, openExternal, smsLink, whatsAppLink } from '../lib/share'
import { supabase, type Invite, type Profile, type Role } from '../lib/supabase'

const ROLE_LABEL: Record<Role, string> = { master_admin: 'Master admin', admin: 'Admin' }

export default function Admins() {
  const { isFull, profile: me } = useAuth()
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [full, setFull] = useState(false)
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
    const row = { email: email.trim().toLowerCase(), role: 'admin' as Role, full_name: name.trim() || null, phone: phone.trim() || null, full_access: full }
    const { error } = await supabase.from('admin_invites').insert(row)
    setError(error?.message ?? null)
    await load()
    if (!error) {
      setEmail('')
      setName('')
      setPhone('')
      setFull(false)
      // Open WhatsApp straight away with the invite ready to send.
      if (row.phone) openExternal(whatsAppLink(row.phone, inviteMessage(row.full_name, row.email)))
    }
  }

  const joined = new Set(profiles.map((p) => p.email))
  const pending = invites.filter((i) => !joined.has(i.email))

  return (
    <div className="narrow-page" style={{ maxWidth: 820 }}>
      <PageHeader title="Admins" subtitle="Family members who can use the app" />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="card list-card">
        {profiles.map((p) => (
          <div className="list-row wrap" key={p.id}>
            <Avatar name={p.full_name || p.email} size={44} />
            <div className="grow">
              <div className="title ellipsis">{p.full_name || p.email}</div>
              <div className="sub ellipsis">{p.email}</div>
            </div>
            <span className={`badge ${p.role === 'master_admin' ? 'brand' : p.full_access ? 'blue' : ''} plain`}>
              {p.role === 'admin' && p.full_access ? 'Admin, full rights' : ROLE_LABEL[p.role]}
            </span>
            <span className={`badge ${p.active ? 'green' : 'red'}`}>{p.active ? 'Active' : 'Blocked'}</span>
            {isFull && p.id !== me?.id && p.role !== 'master_admin' && (
              <div className="actions">
                <button
                  className="soft sm"
                  title={p.full_access ? 'Take away the right to manage admins' : 'Let them add, block and remove admins too'}
                  onClick={() => run(supabase.from('profiles').update({ full_access: !p.full_access }).eq('id', p.id))}
                >
                  <Icon name="shield" size={16} /> {p.full_access ? 'Remove full rights' : 'Give full rights'}
                </button>
                <button className="secondary sm" onClick={() => run(supabase.from('profiles').update({ active: !p.active }).eq('id', p.id))}>
                  {p.active ? 'Block' : 'Unblock'}
                </button>
                <button
                  className="danger-soft sm"
                  onClick={() =>
                    window.confirm(`Remove ${p.full_name || p.email}? They will not be able to log in until you invite them again.`) &&
                    run(
                      supabase
                        .from('admin_invites')
                        .delete()
                        .eq('email', p.email)
                        .then(() => supabase.from('profiles').delete().eq('id', p.id)),
                    )
                  }
                >
                  <Icon name="trash" size={16} /> Remove
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {isFull ? (
        <>
          {pending.length > 0 && (
            <Section title="Invited, not logged in yet">
              <div className="card list-card">
                {pending.map((i) => (
                  <div className="list-row wrap" key={i.email}>
                    <span className="stat-icon tone-amber" style={{ margin: 0 }}>
                      <Icon name="clock" size={18} />
                    </span>
                    <div className="grow">
                      <div className="title ellipsis">
                        {i.full_name || i.email}
                        {i.full_access && <span className="badge plain blue" style={{ marginLeft: 8 }}>Full rights</span>}
                      </div>
                      {i.full_name && <div className="sub ellipsis">{i.email}</div>}
                    </div>
                    <div className="actions">
                      {i.phone && (
                        <>
                          <button className="link sm" onClick={() => openExternal(whatsAppLink(i.phone!, inviteMessage(i.full_name, i.email)))}>
                            <Icon name="send" size={16} /> WhatsApp
                          </button>
                          <button className="link sm" onClick={() => openExternal(smsLink(i.phone!, inviteMessage(i.full_name, i.email)))}>
                            <Icon name="sms" size={16} /> SMS
                          </button>
                        </>
                      )}
                      <button className="link sm" onClick={() => run(supabase.from('admin_invites').delete().eq('email', i.email))}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}
          <Section title="Invite a family member">
            <form onSubmit={invite} className="card form-grid two">
              <label>
                Name
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Mobile number (for WhatsApp / SMS)
                <input type="tel" inputMode="tel" placeholder="98xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="span-2">
                Email (they log in with this)
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className={`span-2 toggle ${full ? 'on' : ''}`} style={{ width: 'fit-content' }}>
                <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
                <Icon name="shield" size={16} /> Give full rights (can also add, block and remove admins)
              </label>
              <div className="span-2 stack">
                <button className="whatsapp" style={{ width: 'fit-content' }}>
                  <Icon name="userPlus" size={18} /> Invite and send on WhatsApp
                </button>
                <p className="muted small">
                  WhatsApp opens with the invite ready; just tap Send. Every admin can manage flats, renters, bills and settings. Only
                  admins with full rights can also manage other admins. Nobody can block or remove the master admin.
                </p>
              </div>
            </form>
          </Section>
        </>
      ) : (
        <p className="hint" style={{ marginTop: 16 }}>
          <Icon name="shield" size={18} /> Only the master admin and admins with full rights can add or remove admins.
        </p>
      )}
    </div>
  )
}
