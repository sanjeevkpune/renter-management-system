-- Step 4: log of bills and reminders sent to renters on WhatsApp / SMS.
-- Run this in the Supabase SQL editor after the earlier migration files.

create table if not exists public.bill_messages (
  id       uuid primary key default gen_random_uuid(),
  bill_id  uuid not null references public.bills (id) on delete cascade,
  kind     text not null check (kind in ('bill', 'reminder')),
  channel  text not null default 'whatsapp' check (channel in ('whatsapp', 'sms', 'other')),
  sent_at  timestamptz not null default now(),
  sent_by  uuid references public.profiles (id) default auth.uid()
);
create index if not exists bill_messages_bill on public.bill_messages (bill_id, sent_at desc);

alter table public.bill_messages enable row level security;
create policy "admins full access" on public.bill_messages for all using (public.is_admin()) with check (public.is_admin());
