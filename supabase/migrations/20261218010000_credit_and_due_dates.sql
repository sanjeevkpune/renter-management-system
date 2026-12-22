-- Fixes from the 18 Dec 2026 full UI test.
--
-- 1. Overpayment becomes credit. If a renter pays more than a bill, the extra
--    is carried to their next bill (it lowers that bill's balance) and, at
--    move-out, shows in the settlement as money to give back.
-- 2. A bill made after its due day gets a due date 5 days from today, so it
--    is not "Overdue" the moment it is made.

-------------------------------------------------------------------------------
-- 1a. bill_balances: same columns as before plus credit_applied at the end.
--     credit_applied = overpaid amount carried from this tenancy's earlier bills.
--     balance and status now take that credit into account.
-------------------------------------------------------------------------------
create or replace view public.bill_balances with (security_invoker = true) as
with base as (
  select
    b.*,
    t.flat_id as t_flat_id,
    t.renter_id as t_renter_id,
    f.building_id as f_building_id,
    (b.rent_amount + b.electricity_amount + b.other_amount) as total,
    coalesce(p.paid, 0) as paid
  from public.bills b
  join public.tenancies t on t.id = b.tenancy_id
  join public.flats f on f.id = t.flat_id
  left join (select bill_id, sum(amount) as paid from public.payments where purpose = 'bill' group by bill_id) p
    on p.bill_id = b.id
), credited as (
  select base.*,
    greatest(coalesce(sum(paid - total) over (
      partition by tenancy_id order by billing_month
      rows between unbounded preceding and 1 preceding), 0), 0) as credit
  from base
)
select
  id, tenancy_id, billing_month, rent_amount, previous_reading, current_reading, rate_per_unit, units,
  electricity_amount, other_amount, other_note, due_date, notes, created_at,
  t_flat_id as flat_id,
  t_renter_id as renter_id,
  f_building_id as building_id,
  total as total_amount,
  paid as paid_amount,
  total - paid - credit as balance,
  case
    when paid + credit >= total then 'paid'
    when current_date > due_date then 'overdue'
    when paid + credit > 0 then 'partly_paid'
    else 'due'
  end as status,
  credit as credit_applied
from credited;
grant select on public.bill_balances to authenticated;

-------------------------------------------------------------------------------
-- 1b. Settlement: unpaid bills net of overpayments; new column bills_credit
--     (overpaid money still with the owner) at the end.
-------------------------------------------------------------------------------
create or replace view public.tenancy_settlement with (security_invoker = true) as
select
  t.id as tenancy_id, t.renter_id, t.flat_id, f.label as flat_label, f.building_id, b.name as building_name,
  t.start_date, t.end_date, t.monthly_rent, t.advance_amount as advance_agreed, t.end_meter_reading,
  coalesce(bl.billed, 0)   as bills_total,
  coalesce(bl.paid, 0)     as bills_paid,
  greatest(coalesce(bl.billed, 0) - coalesce(bl.paid, 0), 0) as bills_balance,
  coalesce(bl.unpaid_count, 0) as unpaid_bills,
  case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end as advance_received,
  coalesce(pa.advance_out, 0) as advance_refunded,
  case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end - coalesce(pa.advance_out, 0) as advance_held,
  coalesce(pa.other_in, 0) as other_received,
  coalesce(bl.billed, 0) - coalesce(bl.paid, 0) + coalesce(dd.total, 0)
    - (case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end - coalesce(pa.advance_out, 0)) as net_due,
  pa.last_payment_on,
  coalesce(dd.total, 0) as deductions,
  greatest(coalesce(bl.paid, 0) - coalesce(bl.billed, 0), 0) as bills_credit
from public.tenancies t
join public.flats f on f.id = t.flat_id
join public.buildings b on b.id = f.building_id
left join (
  select tenancy_id, sum(total_amount) as billed, sum(paid_amount) as paid,
         count(*) filter (where balance > 0) as unpaid_count
  from public.bill_balances group by tenancy_id
) bl on bl.tenancy_id = t.id
left join (
  select tenancy_id,
         sum(amount) filter (where purpose = 'advance') as advance_in,
         sum(amount) filter (where purpose = 'advance_refund') as advance_out,
         sum(amount) filter (where purpose = 'other') as other_in,
         max(paid_on) as last_payment_on
  from public.payments group by tenancy_id
) pa on pa.tenancy_id = t.id
left join (
  select tenancy_id, sum(amount) as total from public.tenancy_deductions group by tenancy_id
) dd on dd.tenancy_id = t.id;
grant select on public.tenancy_settlement to authenticated;

-------------------------------------------------------------------------------
-- 2. save_bill: a new bill whose due day has already passed is due in 5 days.
-------------------------------------------------------------------------------
create or replace function public.save_bill(
  p_tenancy_id uuid,
  p_month date,
  p_current_reading numeric,
  p_rent_amount numeric default null,      -- null = the tenancy's monthly rent
  p_other_amount numeric default 0,
  p_other_note text default null,
  p_previous_reading numeric default null  -- null = last bill's reading (or move-in reading)
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_t tenancies%rowtype;
  v_building uuid;
  v_prev numeric;
  v_rate numeric;
  v_id uuid;
  v_due date;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  select * into v_t from tenancies where id = p_tenancy_id;
  if v_t.id is null then raise exception 'Tenancy not found'; end if;
  select building_id into v_building from flats where id = v_t.flat_id;

  v_prev := coalesce(p_previous_reading,
    (select current_reading from bills where tenancy_id = p_tenancy_id and billing_month < v_month and current_reading is not null
      order by billing_month desc limit 1),
    v_t.start_meter_reading);
  if p_current_reading is not null and p_current_reading < v_prev then
    raise exception 'Current reading (%) is less than the previous reading (%)', p_current_reading, v_prev;
  end if;
  v_rate := rate_on(v_building, v_month);
  if p_current_reading is not null and v_rate is null then
    raise exception 'Set the electricity rate for this building first';
  end if;

  select id into v_id from bills where tenancy_id = p_tenancy_id and billing_month = v_month;
  if v_id is null then
    v_due := make_date(extract(year from v_month)::int, extract(month from v_month)::int, least(v_t.due_day, 28));
    -- Made late (after the due day, for this month or a later one): give 5 days.
    if v_due < current_date and v_month >= date_trunc('month', current_date)::date then
      v_due := current_date + 5;
    end if;
    insert into bills (tenancy_id, billing_month, rent_amount, previous_reading, current_reading, rate_per_unit,
                       other_amount, other_note, due_date)
    values (p_tenancy_id, v_month, coalesce(p_rent_amount, v_t.monthly_rent), v_prev, p_current_reading, v_rate,
            coalesce(p_other_amount, 0), p_other_note, v_due)
    returning id into v_id;
  else
    update bills set rent_amount = coalesce(p_rent_amount, rent_amount), previous_reading = v_prev,
                     current_reading = p_current_reading, rate_per_unit = v_rate,
                     other_amount = coalesce(p_other_amount, 0), other_note = p_other_note
    where id = v_id;
  end if;
  return v_id;
end;
$$;
