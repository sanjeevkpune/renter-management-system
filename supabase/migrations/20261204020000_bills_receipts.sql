-- Step 3: monthly bills, payments and receipts.
-- Run this in the Supabase SQL editor after the earlier migration files.

-------------------------------------------------------------------------------
-- Settings printed on receipts (owner name, address, UPI ID, ...)
-------------------------------------------------------------------------------
create table if not exists public.app_settings (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
create policy "admins full access" on public.app_settings for all using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value) values
  ('owner_name', null), ('owner_address', null), ('owner_phone', null), ('upi_id', null), ('receipt_footer', 'Thank you!')
on conflict do nothing;

-------------------------------------------------------------------------------
-- Tenancies that are active at any time during a month, with their bill.
-------------------------------------------------------------------------------
create or replace function public.month_sheet(p_month date)
returns table (
  tenancy_id uuid, building_id uuid, building_name text, flat_id uuid, flat_label text,
  renter_id uuid, renter_name text, renter_whatsapp text, monthly_rent numeric, due_day smallint,
  previous_reading numeric, rate_per_unit numeric,
  bill_id uuid, current_reading numeric, units numeric, rent_amount numeric, electricity_amount numeric,
  other_amount numeric, total_amount numeric, paid_amount numeric, balance numeric, status text, due_date date
)
language sql stable security invoker set search_path = public as $$
  with m as (select date_trunc('month', p_month)::date as start, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as finish)
  select
    t.id, b.id, b.name, f.id, f.label, r.id, r.full_name, coalesce(r.whatsapp, r.phone), t.monthly_rent, t.due_day,
    coalesce(bb.previous_reading, prev.current_reading, t.start_meter_reading),
    coalesce(bb.rate_per_unit, rate_on(b.id, m.start)),
    bb.id, bb.current_reading, bb.units, bb.rent_amount, bb.electricity_amount,
    bb.other_amount, bb.total_amount, bb.paid_amount, bb.balance, bb.status, bb.due_date
  from m
  join tenancies t on t.start_date <= m.finish and (t.end_date is null or t.end_date >= m.start)
  join flats f on f.id = t.flat_id
  join buildings b on b.id = f.building_id
  join renters r on r.id = t.renter_id
  left join bill_balances bb on bb.tenancy_id = t.id and bb.billing_month = m.start
  left join lateral (
    select current_reading from bills pb
    where pb.tenancy_id = t.id and pb.billing_month < m.start and pb.current_reading is not null
    order by pb.billing_month desc limit 1
  ) prev on true
  order by b.name, f.label;
$$;

-------------------------------------------------------------------------------
-- Create or update a month's bill for a tenancy.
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
    insert into bills (tenancy_id, billing_month, rent_amount, previous_reading, current_reading, rate_per_unit,
                       other_amount, other_note, due_date)
    values (p_tenancy_id, v_month, coalesce(p_rent_amount, v_t.monthly_rent), v_prev, p_current_reading, v_rate,
            coalesce(p_other_amount, 0), p_other_note,
            make_date(extract(year from v_month)::int, extract(month from v_month)::int, least(v_t.due_day, 28)))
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

-------------------------------------------------------------------------------
-- Everything a receipt needs, one row per payment.
-------------------------------------------------------------------------------
create or replace view public.receipt_details with (security_invoker = true) as
select
  p.id, p.receipt_no, p.amount, p.mode, p.purpose, p.paid_on, p.reference, p.notes, p.created_at,
  p.tenancy_id, p.bill_id,
  r.full_name as renter_name, coalesce(r.whatsapp, r.phone) as renter_whatsapp,
  f.label as flat_label, b.name as building_name, b.address as building_address, b.id as building_id,
  bl.billing_month, bl.rent_amount, bl.previous_reading, bl.current_reading, bl.units, bl.rate_per_unit,
  bl.electricity_amount, bl.other_amount, bl.other_note,
  (bl.rent_amount + bl.electricity_amount + bl.other_amount) as bill_total,
  (select coalesce(sum(p2.amount), 0) from payments p2
    where p2.bill_id = p.bill_id and p2.purpose = 'bill' and p2.created_at <= p.created_at) as bill_paid,  -- as of this receipt
  pr.full_name as recorded_by_name
from payments p
join tenancies t on t.id = p.tenancy_id
join renters r on r.id = t.renter_id
join flats f on f.id = t.flat_id
join buildings b on b.id = f.building_id
left join bills bl on bl.id = p.bill_id
left join profiles pr on pr.id = p.recorded_by;
