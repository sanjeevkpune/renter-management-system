-- Free extras: meter photos, payment screenshots, move-out deductions and a
-- "home loan interest" expense type for the year-end tax statement.

-- Photo of the electricity meter for a month's bill, and the renter's UPI
-- screenshot for a payment. Both are images in the private app-files bucket.
alter table public.bills    add column if not exists meter_photo_path text;
alter table public.payments add column if not exists proof_path text;

-- Interest on a loan taken for a building can be claimed under
-- "Income from house property", so it gets its own expense type.
alter type public.expense_category add value if not exists 'loan_interest';

-- Amounts kept from the advance when a renter moves out (damage, cleaning, ...).
create table if not exists public.tenancy_deductions (
  id          uuid primary key default gen_random_uuid(),
  tenancy_id  uuid not null references public.tenancies (id) on delete cascade,
  description text not null,
  amount      numeric(12,2) not null check (amount > 0),
  created_by  uuid references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists tenancy_deductions_tenancy on public.tenancy_deductions (tenancy_id);
alter table public.tenancy_deductions enable row level security;
drop policy if exists "admins full access" on public.tenancy_deductions;
create policy "admins full access" on public.tenancy_deductions for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.tenancy_deductions to authenticated;

-- Settlement now takes deductions into account (new column at the end).
create or replace view public.tenancy_settlement with (security_invoker = true) as
select
  t.id as tenancy_id, t.renter_id, t.flat_id, f.label as flat_label, f.building_id, b.name as building_name,
  t.start_date, t.end_date, t.monthly_rent, t.advance_amount as advance_agreed, t.end_meter_reading,
  coalesce(bl.billed, 0)   as bills_total,
  coalesce(bl.paid, 0)     as bills_paid,
  coalesce(bl.balance, 0)  as bills_balance,
  coalesce(bl.unpaid_count, 0) as unpaid_bills,
  case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end as advance_received,
  coalesce(pa.advance_out, 0) as advance_refunded,
  case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end - coalesce(pa.advance_out, 0) as advance_held,
  coalesce(pa.other_in, 0) as other_received,
  coalesce(bl.balance, 0) + coalesce(dd.total, 0)
    - (case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end - coalesce(pa.advance_out, 0)) as net_due,
  pa.last_payment_on,
  coalesce(dd.total, 0) as deductions
from public.tenancies t
join public.flats f on f.id = t.flat_id
join public.buildings b on b.id = f.building_id
left join (
  select tenancy_id, sum(total_amount) as billed, sum(paid_amount) as paid,
         sum(greatest(balance, 0)) as balance, count(*) filter (where balance > 0) as unpaid_count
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
