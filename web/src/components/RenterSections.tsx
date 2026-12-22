import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import ErrorNote from './ErrorNote'
import Icon from './Icon'
import CameraCapture from './CameraCapture'
import { toast } from './Toaster'
import { EmptyState, Section } from './ui'
import { DOC_ACCEPT, DOC_TYPE_LABEL, DOC_TYPE_SHORT, deleteRenterDoc, docUrl, fileSize, uploadRenterDoc } from '../lib/docs'
import { CHANNEL_LABEL, KIND_LABEL, STATUS_LABEL, when } from '../lib/messages'
import { inr, plural, showDate } from '../lib/format'
import { loadSettings, supabase, type DocType, type RenterDocument, type RenterMessage, type Settlement } from '../lib/supabase'
import { sendSettlement, type Deduction } from '../lib/settlement'

/** ID / employment proofs and other papers, kept in private cloud storage. */
export function DocumentsSection({ renterId, docs, onChange }: { renterId: string; docs: RenterDocument[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false)
  const [docType, setDocType] = useState<DocType>('id_proof')
  const [title, setTitle] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [camera, setCamera] = useState(false)
  const pickRef = useRef<HTMLInputElement>(null)
  const shootRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const addFiles = (list: FileList | null) => {
    // Copy now: the input is cleared straight after, which empties the list.
    const picked = list ? [...list] : []
    if (picked.length) setFiles((f) => [...f, ...picked])
  }
  // Phones open their own camera app; computers get the webcam window.
  const takePhoto = () => (window.matchMedia('(pointer: coarse)').matches ? shootRef.current?.click() : setCamera(true))
  const [error, setError] = useState<string | null>(null)

  async function upload(e: FormEvent) {
    e.preventDefault()
    if (!files.length) return
    setBusy(true)
    setError(null)
    try {
      const name = title.trim()
      for (let i = 0; i < files.length; i++) {
        await uploadRenterDoc(renterId, files[i]!, docType, name ? (files.length > 1 ? `${name} (${i + 1} of ${files.length})` : name) : null)
        setFiles((f) => f.slice(1))
      }
      toast(files.length > 1 ? `${files.length} documents uploaded` : 'Document uploaded')
      setFiles([])
      setTitle('')
      setAdding(false)
      onChange()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function open(d: RenterDocument, download = false) {
    // Open the tab first (in the click) so pop-up blockers allow it, then point it at the file.
    const w = download ? null : window.open('about:blank', '_blank')
    try {
      const url = await docUrl(d, download)
      if (w) w.location.href = url
      else window.location.href = url
    } catch (err) {
      w?.close()
      toast((err as Error).message, 'error')
    }
  }

  async function remove(d: RenterDocument) {
    if (!window.confirm(`Delete ${d.file_name}? This cannot be undone.`)) return
    try {
      await deleteRenterDoc(d)
      toast('Document deleted')
      onChange()
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  return (
    <Section
      title="Documents"
      action={
        !adding && (
          <button className="soft sm" onClick={() => setAdding(true)}>
            <Icon name="upload" size={16} /> Upload
          </button>
        )
      }
    >
      {adding && (
        <form onSubmit={upload} className="card form-grid two" style={{ marginBottom: 12 }}>
          <label>
            Type of document
            <select value={docType} onChange={(e) => setDocType(e.target.value as DocType)}>
              {(Object.keys(DOC_TYPE_LABEL) as DocType[]).map((k) => (
                <option key={k} value={k}>
                  {DOC_TYPE_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Name (optional)
            <input placeholder="e.g. Aadhaar front and back" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="span-2 stack" style={{ gap: 8 }}>
            <span className="field-label">Photos or PDFs (up to 10 MB each)</span>
            {files.length > 0 && (
              <div className="list-card file-list">
                {files.map((f, i) => (
                  <div key={i + f.name} className="list-row">
                    <Icon name={f.type === 'application/pdf' ? 'file' : 'camera'} size={18} />
                    <div className="grow">
                      <div className="title ellipsis">{f.name}</div>
                      <div className="sub">{fileSize(f.size)}</div>
                    </div>
                    <button type="button" className="link icon-btn" title="Remove" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => pickRef.current?.click()}>
                <Icon name={files.length ? 'plus' : 'file'} size={16} /> {files.length ? 'Add more files' : 'Choose files'}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={takePhoto}>
                <Icon name="camera" size={16} /> Take photo
              </button>
            </div>
            <input
              ref={pickRef}
              type="file"
              accept={DOC_ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                addFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <input
              ref={shootRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                addFiles(e.target.files)
                e.target.value = ''
              }}
            />
          </div>
          {error && <ErrorNote className="span-2">{error}</ErrorNote>}
          <div className="span-2 actions">
            <button disabled={busy || !files.length}>
              <Icon name="upload" size={16} /> {busy ? 'Uploading…' : files.length > 1 ? `Upload ${files.length} files` : 'Upload'}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setAdding(false)
                setFiles([])
              }}
            >
              Cancel
            </button>
          </div>
          <p className="muted small span-2">Files are private: only admins of this app can open them.</p>
        </form>
      )}
      {camera && <CameraCapture onPhoto={(f) => setFiles((x) => [...x, f])} onClose={() => setCamera(false)} />}
      {docs.length === 0 ? (
        !adding && (
          <EmptyState icon="file" title="No documents yet">
            Upload ID proof (Aadhaar, PAN), employment proof and the rent agreement.
          </EmptyState>
        )
      ) : (
        <div className="card list-card">
          {docs.map((d) => (
            <div key={d.id} className="list-row wrap">
              <span className={`stat-icon ${d.doc_type === 'employment' ? 'tone-violet' : d.doc_type === 'agreement' ? 'tone-blue' : 'tone-brand'}`} style={{ margin: 0 }}>
                <Icon name="file" size={18} />
              </span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="title ellipsis">{d.title || d.file_name}</div>
                <div className="sub">
                  <span className="badge plain brand" style={{ marginRight: 6 }}>
                    {DOC_TYPE_SHORT[d.doc_type]}
                  </span>
                  {fileSize(d.size_bytes)}, {showDate(d.created_at.slice(0, 10))}
                </div>
              </div>
              <div className="actions">
                <button className="link sm" onClick={() => open(d)}>
                  <Icon name="eye" size={16} /> View
                </button>
                <button className="link sm" onClick={() => open(d, true)} aria-label={`Download ${d.title || d.file_name}`}>
                  <Icon name="download" size={16} />
                </button>
                <button className="link sm" onClick={() => remove(d)} aria-label={`Delete ${d.title || d.file_name}`}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

const KIND_ICON = { bill: 'receipt', reminder: 'bell', receipt: 'check', other: 'message' } as const
const STATUS_TONE: Record<RenterMessage['status'], string> = {
  queued: 'amber',
  sending: 'amber',
  sent: 'green',
  failed: 'red',
  skipped: '',
}

/** Every bill, reminder and receipt sent to the renter, newest first. */
export function MessagesSection({ messages, limit = 8 }: { messages: RenterMessage[]; limit?: number }) {
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const shown = all ? messages : messages.slice(0, limit)
  return (
    <Section title={`Messages and alerts${messages.length ? ` (${messages.length})` : ''}`}>
      {messages.length === 0 ? (
        <EmptyState icon="message" title="Nothing sent yet">
          Bills, reminders and receipts you send appear here.
        </EmptyState>
      ) : (
        <div className="card list-card">
          {shown.map((m) => (
            <div key={m.id} className="list-row wrap">
              <span className={`stat-icon tone-${m.kind === 'receipt' ? 'green' : m.kind === 'reminder' ? 'amber' : 'blue'}`} style={{ margin: 0 }}>
                <Icon name={KIND_ICON[m.kind]} size={18} />
              </span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="title">
                  {KIND_LABEL[m.kind]}
                  {m.auto && <span className="badge plain blue" style={{ marginLeft: 8 }}>Automatic</span>}
                </div>
                <div className="sub">
                  {CHANNEL_LABEL[m.channel]}
                  {m.to_address ? `, ${m.to_address}` : ''}, {when(m.sent_at ?? m.created_at)}
                </div>
                {open === m.id && (m.body || m.error) && (
                  <div className="small" style={{ marginTop: 8 }}>
                    {m.error && <p className="error small">{m.error}</p>}
                    {m.subject && <strong>{m.subject}</strong>}
                    {m.body && <pre style={{ whiteSpace: 'pre-wrap', font: 'inherit', margin: '4px 0 0' }}>{m.body}</pre>}
                  </div>
                )}
              </div>
              <span className={`badge ${STATUS_TONE[m.status]}`}>{STATUS_LABEL[m.status]}</span>
              {(m.body || m.error) && (
                <button className="link sm" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                  {open === m.id ? 'Hide' : 'Read'}
                </button>
              )}
              {m.payment_id && (
                <Link className="link sm" to={`/receipts/${m.payment_id}`}>
                  Receipt
                </Link>
              )}
            </div>
          ))}
          {messages.length > limit && (
            <div className="list-row">
              <button className="link sm" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all ${messages.length}`}
              </button>
            </div>
          )}
        </div>
      )}
    </Section>
  )
}

/** Dues, advance held and the final position of one stay. */
export function SettlementCard({
  s,
  renterName,
  phone,
  onChange,
}: {
  s: Settlement
  renterName: string
  phone: string | null
  onChange: () => void
}) {
  const net = Number(s.net_due)
  const settled = Math.abs(net) < 0.5
  const [deductions, setDeductions] = useState<Deduction[]>([])
  const [adding, setAdding] = useState(false)
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)

  const loadDeductions = useCallback(async () => {
    const { data } = await supabase.from('tenancy_deductions').select('*').eq('tenancy_id', s.tenancy_id).order('created_at')
    setDeductions((data as Deduction[]) ?? [])
  }, [s.tenancy_id])
  useEffect(() => {
    loadDeductions()
  }, [loadDeductions])

  async function addDeduction(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('tenancy_deductions').insert({ tenancy_id: s.tenancy_id, description: desc.trim(), amount: Number(amount) })
    setBusy(false)
    if (error) return toast(error.message, 'error')
    setDesc('')
    setAmount('')
    setAdding(false)
    await loadDeductions()
    onChange()
  }

  async function removeDeduction(d: Deduction) {
    const { error } = await supabase.from('tenancy_deductions').delete().eq('id', d.id)
    if (error) return toast(error.message, 'error')
    await loadDeductions()
    onChange()
  }

  async function send() {
    try {
      await sendSettlement(s, renterName, phone, deductions, await loadSettings())
      toast('Settlement sheet ready to send')
      onChange()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'error')
    }
  }

  return (
    <div className="card stack">
      <div className="row wrap" style={{ gap: 10 }}>
        <div className="grow">
          <strong>
            {s.building_name}, Flat {s.flat_label}
          </strong>
          <div className="muted small">
            {showDate(s.start_date)} – {s.end_date ? showDate(s.end_date) : 'now'}
            {s.end_meter_reading != null && `, final meter ${s.end_meter_reading}`}
          </div>
        </div>
        {settled ? (
          <span className="badge green">Settled</span>
        ) : net > 0 ? (
          <span className="badge red">Renter owes {inr(net)}</span>
        ) : (
          <span className="badge amber">Refund {inr(-net)} due</span>
        )}
      </div>
      <div className="breakdown">
        <div>
          <span>Advance held</span>
          <strong className="num">{inr(s.advance_held)}</strong>
          <em>
            got {inr(s.advance_received)}, returned {inr(s.advance_refunded)}
          </em>
        </div>
        {Number(s.bills_credit ?? 0) >= 0.5 ? (
          <div>
            <span>Paid extra on bills</span>
            <strong className="num">{inr(s.bills_credit)}</strong>
            <em>to give back</em>
          </div>
        ) : (
          <div>
            <span>Unpaid bills</span>
            <strong className={`num ${Number(s.bills_balance) > 0 ? 'amount-neg' : ''}`}>{inr(s.bills_balance)}</strong>
            <em>{s.unpaid_bills ? plural(s.unpaid_bills, 'bill') : 'none'}</em>
          </div>
        )}
        <div>
          <span>Deductions</span>
          <strong className={`num ${Number(s.deductions) > 0 ? 'amount-neg' : ''}`}>{inr(s.deductions)}</strong>
          <em>{deductions.length ? plural(deductions.length, 'item') : 'damage, cleaning…'}</em>
        </div>
      </div>
      {deductions.length > 0 && (
        <div className="list-card">
          {deductions.map((d) => (
            <div key={d.id} className="list-row">
              <div className="grow">
                <div className="title">{d.description}</div>
              </div>
              <strong className="num">{inr(d.amount)}</strong>
              <button className="link icon-btn" title="Remove" aria-label={`Remove ${d.description}`} onClick={() => removeDeduction(d)}>
                <Icon name="trash" size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      {adding ? (
        <form className="form-grid two" onSubmit={addDeduction}>
          <label>
            What for
            <input required value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Broken window, painting" />
          </label>
          <label>
            Amount (₹)
            <input required type="number" min="1" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="actions">
            <button disabled={busy}>{busy ? 'Saving…' : 'Add deduction'}</button>
            <button type="button" className="secondary" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {settled && Number(s.bills_balance) + Number(s.deductions) > 0 && (
        <p className="muted small">The dues are covered by the advance kept back.</p>
      )}
      {!settled && (
        <p className="muted small">
          {net > 0
            ? `After using the advance, ${inr(net)} is still to be collected. Record it against the unpaid bills from the Bills page of those months.`
            : `${Number(s.bills_credit ?? 0) >= 0.5 ? `The renter paid ${inr(s.bills_credit)} more than billed. ` : ''}After taking out the dues${Number(s.deductions) ? ' and deductions' : ''}, ${inr(-net)} is to be paid back to the renter (record it as "Advance refund").`}
        </p>
      )}
      <div className="actions">
        <button className="whatsapp sm" onClick={send}>
          <Icon name="share" size={16} /> Send settlement sheet
        </button>
        {!adding && (
          <button className="secondary sm" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Add deduction
          </button>
        )}
        {!settled && net < 0 && (
          <Link className="button soft sm" to={`/payments/new?tenancy=${s.tenancy_id}&purpose=advance_refund&amount=${-net}`}>
            <Icon name="rupee" size={16} /> Record refund of {inr(-net)}
          </Link>
        )}
      </div>
    </div>
  )
}
