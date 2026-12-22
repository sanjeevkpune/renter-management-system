-- Step 6a: renter documents, a message log per renter, settlement of moved-out
-- renters, full-rights admins and a UPI QR code image in settings.

-- ---------------------------------------------------------------------------
-- 1. Renter documents (ID proof, employment proof, agreement...) in a PRIVATE
--    storage bucket. Files are only reachable by logged-in admins through
--    short-lived signed links.
-- ---------------------------------------------------------------------------
create table if not exists public.renter_documents (
  id          uuid primary key default gen_random_uuid(),
  renter_id   uuid not null references public.renters (id) on delete cascade,
  doc_type    text not null default 'id_proof'
              check (doc_type in ('id_proof', 'address_proof', 'employment', 'agreement', 'police_verification', 'photo', 'other')),
  title       text,
  file_path   text not null unique,          -- path inside the renter-docs bucket
  file_name   text not null,
  mime_type   text,
  size_bytes  bigint,
  uploaded_by uuid references public.profiles (id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists renter_documents_renter on public.renter_documents (renter_id, created_at desc);
alter table public.renter_documents enable row level security;
create policy "admins full access" on public.renter_documents for all using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('renter-docs', 'renter-docs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']),
  ('app-files', 'app-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "admins read app buckets" on storage.objects for select to authenticated
  using (bucket_id in ('renter-docs', 'app-files') and public.is_admin());
create policy "admins upload to app buckets" on storage.objects for insert to authenticated
  with check (bucket_id in ('renter-docs', 'app-files') and public.is_admin());
create policy "admins update app buckets" on storage.objects for update to authenticated
  using (bucket_id in ('renter-docs', 'app-files') and public.is_admin())
  with check (bucket_id in ('renter-docs', 'app-files') and public.is_admin());
create policy "admins delete from app buckets" on storage.objects for delete to authenticated
  using (bucket_id in ('renter-docs', 'app-files') and public.is_admin());

-- ---------------------------------------------------------------------------
-- 2. Every message to a renter (bill, reminder, receipt), sent by hand on
--    WhatsApp / SMS or automatically by email. Replaces bill_messages, which
--    is kept (read-only) so nothing old is lost; its rows are copied here.
-- ---------------------------------------------------------------------------
create table if not exists public.renter_messages (
  id          uuid primary key default gen_random_uuid(),
  renter_id   uuid not null references public.renters (id) on delete cascade,
  tenancy_id  uuid references public.tenancies (id),
  bill_id     uuid references public.bills (id) on delete set null,
  payment_id  uuid references public.payments (id) on delete set null,
  kind        text not null check (kind in ('bill', 'reminder', 'receipt', 'other')),
  channel     text not null check (channel in ('whatsapp', 'sms', 'email', 'share', 'other')),
  status      text not null default 'sent' check (status in ('queued', 'sent', 'failed', 'skipped')),
  auto        boolean not null default false,     -- true = sent by the app on its own
  to_address  text,                                -- phone number or email it went to
  subject     text,
  body        text,
  error       text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  sent_by     uuid references public.profiles (id) default auth.uid()
);
create index if not exists renter_messages_renter on public.renter_messages (renter_id, created_at desc);
create index if not exists renter_messages_bill on public.renter_messages (bill_id);
create index if not exists renter_messages_payment on public.renter_messages (payment_id);
create index if not exists renter_messages_queued on public.renter_messages (created_at) where status = 'queued';
alter table public.renter_messages enable row level security;
create policy "admins full access" on public.renter_messages for all using (public.is_admin()) with check (public.is_admin());

insert into public.renter_messages (id, renter_id, tenancy_id, bill_id, kind, channel, status, created_at, sent_at, sent_by)
select m.id, t.renter_id, t.id, m.bill_id, m.kind,
       case m.channel when 'other' then 'share' else m.channel end, 'sent', m.sent_at, m.sent_at, m.sent_by
from public.bill_messages m
join public.bills b on b.id = m.bill_id
join public.tenancies t on t.id = b.tenancy_id
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Settlement of each stay: dues left, advance held, and the net amount.
-- ---------------------------------------------------------------------------
create or replace view public.tenancy_settlement with (security_invoker = true) as
select
  t.id as tenancy_id, t.renter_id, t.flat_id, f.label as flat_label, f.building_id, b.name as building_name,
  t.start_date, t.end_date, t.monthly_rent, t.advance_amount as advance_agreed, t.end_meter_reading,
  coalesce(bl.billed, 0)   as bills_total,
  coalesce(bl.paid, 0)     as bills_paid,
  coalesce(bl.balance, 0)  as bills_balance,
  coalesce(bl.unpaid_count, 0) as unpaid_bills,
  coalesce(pa.advance_in, 0)  as advance_received,
  coalesce(pa.advance_out, 0) as advance_refunded,
  coalesce(pa.advance_in, 0) - coalesce(pa.advance_out, 0) as advance_held,
  coalesce(pa.other_in, 0) as other_received,
  -- > 0: renter still owes this much after using the advance; < 0: owner owes it back.
  coalesce(bl.balance, 0) - (coalesce(pa.advance_in, 0) - coalesce(pa.advance_out, 0)) as net_due,
  pa.last_payment_on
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
) pa on pa.tenancy_id = t.id;

-- ---------------------------------------------------------------------------
-- 4. Full-rights admins: the master admin (or another full-rights admin) can
--    let an admin add, block and remove other admins too. Nobody but the
--    master admin can touch the master admin.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists full_access boolean not null default false;
alter table public.admin_invites add column if not exists full_access boolean not null default false;

create or replace function public.is_full_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and (role = 'master_admin' or full_access));
$$;

drop policy if exists "master manages invites" on public.admin_invites;
create policy "full admins manage invites" on public.admin_invites for all
  using (public.is_full_admin()) with check (public.is_full_admin() and role = 'admin');

drop policy if exists "master manages profiles" on public.profiles;
drop policy if exists "master deletes profiles" on public.profiles;
drop policy if exists "self edits own name" on public.profiles;
create policy "full admins manage admins" on public.profiles for update
  using (public.is_full_admin() and role <> 'master_admin' and id <> auth.uid())
  with check (public.is_full_admin() and role <> 'master_admin');
create policy "full admins remove admins" on public.profiles for delete
  using (public.is_full_admin() and role <> 'master_admin' and id <> auth.uid());
create policy "self edits own name" on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid()
              and role = (select p.role from public.profiles p where p.id = auth.uid())
              and active = (select p.active from public.profiles p where p.id = auth.uid())
              and full_access = (select p.full_access from public.profiles p where p.id = auth.uid()));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_inv admin_invites%rowtype;
  v_role public.app_role;
begin
  select * into v_inv from admin_invites where email = lower(new.email);
  if not exists (select 1 from profiles) then
    v_role := 'master_admin';
  else
    v_role := v_inv.role;
    if v_role is null then
      raise exception 'This email is not invited to Renter Management System';
    end if;
  end if;
  insert into profiles (id, email, full_name, role, full_access)
  values (new.id, lower(new.email),
          coalesce(v_inv.full_name, new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
          v_role, coalesce(v_inv.full_access, false));
  return new;
end;
$$;

create or replace function public.claim_invite() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_inv admin_invites%rowtype;
begin
  select lower(email) into v_email from auth.users where id = auth.uid();
  select * into v_inv from admin_invites where email = v_email;
  if v_inv.email is not null and not exists (select 1 from profiles where id = auth.uid()) then
    insert into profiles (id, email, full_name, role, full_access)
    values (auth.uid(), v_email, v_inv.full_name, v_inv.role, v_inv.full_access);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. New settings: an uploaded UPI QR code image, and the automatic messages.
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value) values
  ('upi_qr_path', null),               -- image in the app-files bucket
  ('auto_reminder_enabled', 'true'),   -- email unpaid renters on the reminder day
  ('auto_reminder_day', '5'),          -- day of the month (evening, 8 PM India time)
  ('auto_receipt_enabled', 'true')     -- email the receipt as soon as a payment is saved
on conflict do nothing;

grant select, insert, update, delete on public.renter_documents, public.renter_messages to authenticated;
grant select on public.tenancy_settlement to authenticated;
grant execute on function public.is_full_admin() to authenticated;
