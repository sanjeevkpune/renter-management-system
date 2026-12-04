-- Renter Management System: initial schema
-- Run this once in the Supabase SQL editor (or with `supabase db push`).

create extension if not exists pgcrypto;

-------------------------------------------------------------------------------
-- Admins and roles
-------------------------------------------------------------------------------
create type public.app_role as enum ('master_admin', 'admin');

-- Emails allowed to log in. The master admin adds rows here; anyone else who
-- tries to sign up is rejected.
create table public.admin_invites (
  email      text primary key check (email = lower(email)),
  role       public.app_role not null default 'admin',
  full_name  text,
  phone      text,                          -- for sending the invite by WhatsApp / SMS
  invited_at timestamptz not null default now()
);

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null unique,
  full_name  text,
  role       public.app_role not null default 'admin',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Only one master admin at a time.
create unique index profiles_one_master on public.profiles (role) where role = 'master_admin';

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active);
$$;

create or replace function public.is_master_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'master_admin');
$$;

-- When a new login is created: the very first user becomes master admin,
-- later users must be on the invite list, everyone else is refused.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role public.app_role;
begin
  if not exists (select 1 from profiles) then
    v_role := 'master_admin';
  else
    select role into v_role from admin_invites where email = lower(new.email);
    if v_role is null then
      raise exception 'This email is not invited to Renter Management System';
    end if;
  end if;
  insert into profiles (id, email, full_name, role)
  values (new.id, lower(new.email),
          coalesce((select full_name from admin_invites where email = lower(new.email)),
                   new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
          v_role);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Lets a removed admin who is invited again get access back on next login.
create or replace function public.claim_invite() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_role public.app_role;
begin
  select lower(email) into v_email from auth.users where id = auth.uid();
  select role into v_role from admin_invites where email = v_email;
  if v_role is not null and not exists (select 1 from profiles where id = auth.uid()) then
    insert into profiles (id, email, full_name, role)
    values (auth.uid(), v_email, (select full_name from admin_invites where email = v_email), v_role);
  end if;
end;
$$;

alter table public.admin_invites enable row level security;
alter table public.profiles enable row level security;

create policy "admins read invites" on public.admin_invites for select using (public.is_admin());
create policy "master manages invites" on public.admin_invites for all
  using (public.is_master_admin()) with check (public.is_master_admin());

create policy "admins read profiles" on public.profiles for select using (public.is_admin());
create policy "master manages profiles" on public.profiles for update
  using (public.is_master_admin()) with check (public.is_master_admin());
create policy "master deletes profiles" on public.profiles for delete
  using (public.is_master_admin() and role <> 'master_admin');
-- Admins may edit their own name, but not their role or active flag.
create policy "self edits own name" on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select p.role from public.profiles p where p.id = auth.uid())
              and active = (select p.active from public.profiles p where p.id = auth.uid()));

-------------------------------------------------------------------------------
-- Property: buildings, flats
-------------------------------------------------------------------------------
create type public.building_status as enum ('active', 'sold', 'inactive');
create type public.flat_status as enum ('vacant', 'let', 'owner_occupied', 'inactive');

create table public.buildings (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  address    text,
  status     public.building_status not null default 'active',
  sold_on    date,
  notes      text,
  created_at timestamptz not null default now()
);

create table public.flats (
  id           uuid primary key default gen_random_uuid(),
  building_id  uuid not null references public.buildings (id),
  label        text not null,              -- e.g. "101", "Ground floor left"
  floor        text,
  status       public.flat_status not null default 'vacant',
  meter_number text,
  notes        text,
  created_at   timestamptz not null default now(),
  unique (building_id, label)
);

-------------------------------------------------------------------------------
-- Renters and tenancies (who lives where, from when to when)
-------------------------------------------------------------------------------
create table public.renters (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null,
  phone      text,
  whatsapp   text,                         -- with country code, e.g. 919876543210
  email      text,
  id_proof   text,
  notes      text,
  created_at timestamptz not null default now()
);

create table public.tenancies (
  id                  uuid primary key default gen_random_uuid(),
  flat_id             uuid not null references public.flats (id),
  renter_id           uuid not null references public.renters (id),
  start_date          date not null,
  end_date            date,                -- null while the renter still lives there
  monthly_rent        numeric(12,2) not null check (monthly_rent >= 0),
  advance_amount      numeric(12,2) not null default 0 check (advance_amount >= 0),
  start_meter_reading numeric(12,2) not null default 0,
  due_day             smallint not null default 5 check (due_day between 1 and 28),
  notes               text,
  created_at          timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
-- A flat can have only one current tenancy.
create unique index tenancies_one_current_per_flat on public.tenancies (flat_id) where end_date is null;

-------------------------------------------------------------------------------
-- Electricity
-------------------------------------------------------------------------------
create table public.electricity_rates (
  id             uuid primary key default gen_random_uuid(),
  building_id    uuid not null references public.buildings (id),
  rate_per_unit  numeric(10,2) not null check (rate_per_unit >= 0),
  effective_from date not null,
  created_at     timestamptz not null default now(),
  unique (building_id, effective_from)
);

-- Rate in force for a building on a given date.
create or replace function public.rate_on(p_building uuid, p_date date) returns numeric
language sql stable as $$
  select rate_per_unit from public.electricity_rates
  where building_id = p_building and effective_from <= p_date
  order by effective_from desc limit 1;
$$;

-------------------------------------------------------------------------------
-- Monthly bills (rent + electricity) and payments
-------------------------------------------------------------------------------
create table public.bills (
  id                 uuid primary key default gen_random_uuid(),
  tenancy_id         uuid not null references public.tenancies (id),
  billing_month      date not null check (extract(day from billing_month) = 1),
  rent_amount        numeric(12,2) not null default 0,
  previous_reading   numeric(12,2),
  current_reading    numeric(12,2),
  rate_per_unit      numeric(10,2),
  units              numeric(12,2) generated always as (coalesce(current_reading - previous_reading, 0)) stored,
  electricity_amount numeric(12,2) generated always as (round(coalesce((current_reading - previous_reading) * rate_per_unit, 0), 2)) stored,
  other_amount       numeric(12,2) not null default 0,
  other_note         text,
  due_date           date not null,
  notes              text,
  created_at         timestamptz not null default now(),
  unique (tenancy_id, billing_month),
  check (current_reading is null or previous_reading is null or current_reading >= previous_reading)
);

create type public.payment_purpose as enum ('bill', 'advance', 'advance_refund', 'other');
create type public.payment_mode as enum ('cash', 'upi', 'bank_transfer', 'cheque', 'online_gateway');

create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  tenancy_id  uuid not null references public.tenancies (id),
  bill_id     uuid references public.bills (id),
  purpose     public.payment_purpose not null default 'bill',
  amount      numeric(12,2) not null check (amount > 0),
  mode        public.payment_mode not null,
  paid_on     date not null default current_date,
  reference   text,                         -- UPI / bank transaction id
  notes       text,
  receipt_no  text unique,
  recorded_by uuid references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now(),
  check (purpose <> 'bill' or bill_id is not null)
);

-- Receipt numbers restart every Indian financial year (April-March): RCPT/2026-27/0001
create table public.receipt_counters (
  financial_year text primary key,
  last_number    integer not null default 0
);

create or replace function public.financial_year(p_date date) returns text
language sql immutable as $$
  select case when extract(month from p_date) >= 4
    then extract(year from p_date)::int || '-' || lpad(((extract(year from p_date)::int + 1) % 100)::text, 2, '0')
    else (extract(year from p_date)::int - 1) || '-' || lpad((extract(year from p_date)::int % 100)::text, 2, '0')
  end;
$$;

create or replace function public.assign_receipt_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_fy text := financial_year(new.paid_on);
  v_no integer;
begin
  if new.receipt_no is null then
    insert into receipt_counters (financial_year, last_number) values (v_fy, 1)
    on conflict (financial_year) do update set last_number = receipt_counters.last_number + 1
    returning last_number into v_no;
    new.receipt_no := 'RCPT/' || v_fy || '/' || lpad(v_no::text, 4, '0');
  end if;
  return new;
end;
$$;

create trigger payments_receipt_no before insert on public.payments
  for each row execute function public.assign_receipt_no();

-------------------------------------------------------------------------------
-- Expenses: maintenance, municipal tax, etc.
-------------------------------------------------------------------------------
create type public.expense_category as enum ('maintenance', 'municipal_tax', 'electricity_board', 'water', 'repairs', 'other');

create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  building_id     uuid references public.buildings (id),
  flat_id         uuid references public.flats (id),
  category        public.expense_category not null,
  amount          numeric(12,2) not null check (amount > 0),
  spent_on        date not null default current_date,
  vendor          text,
  description     text,
  period_label    text,                     -- e.g. "2026-27" for a yearly tax
  attachment_path text,                     -- bill photo in Supabase storage
  recorded_by     uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now()
);

-------------------------------------------------------------------------------
-- Handy views
-------------------------------------------------------------------------------
create view public.bill_balances with (security_invoker = true) as
select
  b.*,
  t.flat_id,
  t.renter_id,
  f.building_id,
  (b.rent_amount + b.electricity_amount + b.other_amount) as total_amount,
  coalesce(p.paid, 0) as paid_amount,
  (b.rent_amount + b.electricity_amount + b.other_amount) - coalesce(p.paid, 0) as balance,
  case
    when coalesce(p.paid, 0) >= (b.rent_amount + b.electricity_amount + b.other_amount) then 'paid'
    when current_date > b.due_date then 'overdue'
    when coalesce(p.paid, 0) > 0 then 'partly_paid'
    else 'due'
  end as status
from public.bills b
join public.tenancies t on t.id = b.tenancy_id
join public.flats f on f.id = t.flat_id
left join (select bill_id, sum(amount) as paid from public.payments where purpose = 'bill' group by bill_id) p
  on p.bill_id = b.id;

-------------------------------------------------------------------------------
-- Row level security: only active admins can see or change anything.
-------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['buildings','flats','renters','tenancies','electricity_rates','bills','payments','expenses','receipt_counters']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "admins full access" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-------------------------------------------------------------------------------
-- Starting data
-------------------------------------------------------------------------------
insert into public.buildings (name) values ('Ashok Nagar'), ('Chandmari Road');
