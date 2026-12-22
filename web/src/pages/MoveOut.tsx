import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ErrorNote from '../components/ErrorNote'
import Icon from '../components/Icon'
import { Avatar, PageHeader, Skeleton } from '../components/ui'
import { toast } from '../components/Toaster'
import { daysInMonth, daysInclusive, inr, monthName, num, showDate, text, today } from '../lib/format'
import { supabase, type FlatStatus, type Settlement, type SheetRow, type Tenancy } from '../lib/supabase'

interface TenancyInfo extends Tenancy {
  renters: { full_name: string }
  flats: { label: string; building_id: string; buildings: { name: string } }
}

export default function MoveOut() {
  const { tenancyId } = useParams()
  const navigate = useNavigate()
  const [t, setT] = useState<TenancyInfo | null>(null)
  const [end, setEnd] = useState(today())
  const [meter, setMeter] = useState('')
  const [after, setAfter] = useState<FlatStatus>('vacant')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The move-out month's bill (if any) and what is owed so far.
  const [sheet, setSheet] = useState<SheetRow | null>(null)
  const [otherNote, setOtherNote] = useState<string | null>(null)
  const [settle, setSettle] = useState<Settlement | null>(null)
  const [finalRent, setFinalRent] = useState('')
  const endMonth = end.slice(0, 7)

  useEffect(() => {
    supabase
      .from('tenancy_settlement')
      .select('*')
      .eq('tenancy_id', tenancyId!)
      .single()
      .then(({ data }) => setSettle(data as Settlement))
  }, [tenancyId])

  useEffect(() => {
    if (!t || !end) return
    let live = true
    supabase.rpc('month_sheet', { p_month: `${endMonth}-01` }).then(async ({ data }) => {
      const row = ((data as SheetRow[]) ?? []).find((r) => r.tenancy_id === tenancyId) ?? null
      let note: string | null = null
      if (row?.bill_id) {
        const b = await supabase.from('bills').select('other_note').eq('id', row.bill_id).single()
        note = (b.data as { other_note: string | null } | null)?.other_note ?? null
      }
      if (!live) return
      setSheet(row)
      setOtherNote(note)
      // No bill yet for the last month: rent for the days actually stayed.
      if (row && !row.bill_id) {
        const from = t.start_date > `${endMonth}-01` ? t.start_date : `${endMonth}-01`
        const days = Math.max(daysInclusive(from, end), 0)
        setFinalRent(String(Math.round((Number(t.monthly_rent) * days) / daysInMonth(endMonth))))
      }
    })
    return () => {
      live = false
    }
  }, [t, end, endMonth, tenancyId])

  // Electricity since the last reading, up to the final reading.
  const meterNum = num(meter)
  const fromReading = sheet ? Number(sheet.previous_reading) : null
  const lowMeter = meterNum != null && fromReading != null && meterNum < fromReading
  const rate = sheet?.rate_per_unit != null ? Number(sheet.rate_per_unit) : null
  const finalUnits = meterNum != null && fromReading != null && !lowMeter ? meterNum - fromReading : null
  const finalElec = finalUnits != null && rate != null ? Math.round(finalUnits * rate * 100) / 100 : 0
  const finalTotal = sheet?.bill_id
    ? Number(sheet.rent_amount ?? 0) + (finalUnits != null ? finalElec : Number(sheet.electricity_amount ?? 0)) + Number(sheet.other_amount ?? 0)
    : Number(finalRent || 0) + finalElec
  const extraBilled = sheet?.bill_id ? finalTotal - Number(sheet.total_amount ?? 0) : sheet ? finalTotal : 0
  const makesFinalBill = sheet != null && (sheet.bill_id ? finalUnits != null : finalTotal > 0)
  const owedBills = settle ? Number(settle.bills_total) - Number(settle.bills_paid) + (makesFinalBill ? extraBilled : 0) : 0
  const net = settle ? owedBills + Number(settle.deductions ?? 0) - Number(settle.advance_held) : 0

  useEffect(() => {
    supabase
      .from('tenancies')
      .select('*, renters(full_name), flats(label, building_id, buildings(name))')
      .eq('id', tenancyId!)
      .single()
      .then(({ data, error }) => {
        setT(data as TenancyInfo)
        setError(error?.message ?? null)
      })
  }, [tenancyId])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lowMeter) {
      setError(`The final reading can't be less than the last reading (${fromReading}).`)
      return
    }
    setError(null)
    setBusy(true)
    // Bill the last month first: new bill for the days stayed, or the existing
    // bill brought up to the final meter reading.
    if (sheet && makesFinalBill) {
      const { error: billError } = await supabase.rpc('save_bill', {
        p_tenancy_id: tenancyId,
        p_month: `${endMonth}-01`,
        p_current_reading: meterNum ?? sheet.current_reading,
        p_rent_amount: sheet.bill_id ? null : Number(finalRent || 0),
        p_other_amount: sheet.bill_id ? Number(sheet.other_amount ?? 0) : 0,
        p_other_note: sheet.bill_id ? otherNote : 'Final bill at move-out',
      })
      if (billError) {
        setBusy(false)
        setError('Could not make the final bill: ' + billError.message)
        return
      }
    }
    const { error } = await supabase.rpc('move_out', {
      p_tenancy_id: tenancyId,
      p_end_date: end,
      p_end_meter_reading: num(meter),
      p_flat_status: after,
      p_notes: text(notes),
    })
    setBusy(false)
    if (error) setError(error.message)
    else {
      toast(`${t!.renters.full_name} moved out`)
      navigate(`/renters/${t!.renter_id}`, { replace: true })
    }
  }

  if (!t) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={3} />

  return (
    <div className="narrow-page">
      <PageHeader back={{ to: `/buildings/${t.flats.building_id}`, label: t.flats.buildings.name }} title="Move out" />
      <div className="card row" style={{ marginBottom: 14 }}>
        <Avatar name={t.renters.full_name} size={48} />
        <div className="grow">
          <strong>{t.renters.full_name}</strong>
          <div className="muted small">
            Flat {t.flats.label}, since {showDate(t.start_date)}, rent {inr(t.monthly_rent)}, advance {inr(t.advance_amount)}
          </div>
        </div>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <form onSubmit={submit} className="card form-grid">
        <label>
          Move-out date
          <input required type="date" value={end} onChange={(e) => setEnd(e.target.value)} min={t.start_date} />
        </label>
        <label>
          Final electricity meter reading
          <input type="number" min="0" step="0.01" inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} />
          {fromReading != null && <small className="muted">Last reading: {fromReading}</small>}
        </label>
        {lowMeter && <p className="error small">The final reading can't be less than the last reading ({fromReading}).</p>}
        {sheet && !sheet.bill_id && (
          <label>
            Rent for {monthName(endMonth)} ({showDate(t.start_date > `${endMonth}-01` ? t.start_date : `${endMonth}-01`)} to {showDate(end)})
            <input type="number" min="0" inputMode="numeric" value={finalRent} onChange={(e) => setFinalRent(e.target.value)} />
            <small className="muted">Worked out for the days stayed. Change it if you charge the full month ({inr(t.monthly_rent)}).</small>
          </label>
        )}
        {sheet && makesFinalBill && (
          <div className="hint">
            <Icon name="receipt" size={18} />
            <span>
              {sheet.bill_id
                ? `The ${monthName(endMonth)} bill will be updated to the final reading: ${finalUnits} units from ${fromReading}, new total ${inr(finalTotal)}.`
                : `A final ${monthName(endMonth)} bill of ${inr(finalTotal)} will be made${finalUnits != null ? ` (rent + ${finalUnits} units of electricity)` : ''}.`}
            </span>
          </div>
        )}
        {settle && (
          <div className="card settle-preview">
            <strong>Settlement after move-out</strong>
            <dl className="mini-dl">
              <dt>Advance held</dt>
              <dd className="num">{inr(settle.advance_held)}</dd>
              <dt>{owedBills >= 0 ? 'Bills still unpaid' : 'Paid extra on bills'}</dt>
              <dd className="num">{inr(Math.abs(owedBills))}</dd>
              {Number(settle.deductions ?? 0) > 0 && (
                <>
                  <dt>Deductions</dt>
                  <dd className="num">{inr(settle.deductions)}</dd>
                </>
              )}
              <dt>
                <strong>{Math.abs(net) < 0.5 ? 'Fully settled' : net > 0 ? 'Renter still owes' : 'Give back to renter'}</strong>
              </dt>
              <dd className="num">
                <strong>{inr(Math.abs(net))}</strong>
              </dd>
            </dl>
            <small className="muted">Add damage or cleaning deductions on the renter's page after move-out.</small>
          </div>
        )}
        <label>
          After move-out the flat is
          <select value={after} onChange={(e) => setAfter(e.target.value as FlatStatus)}>
            <option value="vacant">Vacant (to let again)</option>
            <option value="owner_occupied">Kept by the owner</option>
            <option value="inactive">Not in use</option>
          </select>
        </label>
        <label>
          Notes (advance refund, damages, etc.)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <p className="muted small">
          After moving out, the renter is listed under Renters › Moved out with their documents, payments and a settlement
          summary (dues against the advance), where you can record the advance refund.
        </p>
        <button className="danger block" disabled={busy}>
          <Icon name="doorOut" size={18} /> {busy ? 'Saving…' : 'Confirm move out'}
        </button>
      </form>
    </div>
  )
}
