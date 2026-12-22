-- Step 6b: automatic emails, free of charge.
--  * On the reminder day (default the 5th, 8 PM India time) every renter who
--    has not paid and has an email address gets a reminder with a UPI link and
--    QR code.
--  * As soon as a payment is saved, the renter gets the receipt PDF by email.
-- Messages are queued in renter_messages; the "send-messages" Edge Function
-- sends them through Gmail SMTP (secrets SMTP_USER / SMTP_PASS).
--
-- Needs two Vault secrets, created once (see README):
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<anon / publishable key>', 'anon_key');

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- 'sending' = picked up by the Edge Function, so two runs never send twice.
alter table public.renter_messages drop constraint if exists renter_messages_status_check;
alter table public.renter_messages add constraint renter_messages_status_check
  check (status in ('queued', 'sending', 'sent', 'failed', 'skipped'));

create or replace function public.setting(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select value from app_settings where key = p_key;
$$;

-- Ask the Edge Function to send whatever is queued. pg_net sends the request
-- after the current transaction commits, so it never slows a save down.
create or replace function public.flush_outbox() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'anon_key';
  if v_url is null or v_key is null then return; end if;
  -- A run that crashed half-way leaves rows in 'sending': try them again.
  update renter_messages set status = 'queued'
   where status = 'sending' and coalesce(sent_at, created_at) < now() - interval '30 minutes';
  perform net.http_post(
    url := v_url || '/functions/v1/send-messages',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'apikey', v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;

-- Queue a receipt email when a payment is saved (if the renter has an email).
create or replace function public.queue_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_renter uuid;
  v_email text;
begin
  if coalesce(setting('auto_receipt_enabled'), 'true') <> 'true' then return new; end if;
  select r.id, nullif(trim(r.email), '') into v_renter, v_email
  from tenancies t join renters r on r.id = t.renter_id where t.id = new.tenancy_id;
  if v_email is null then return new; end if;
  insert into renter_messages (renter_id, tenancy_id, bill_id, payment_id, kind, channel, status, auto, to_address, sent_by)
  values (v_renter, new.tenancy_id, new.bill_id, new.id, 'receipt', 'email', 'queued', true, v_email, null);
  perform flush_outbox();
  return new;
end;
$$;

drop trigger if exists payments_queue_receipt on public.payments;
create trigger payments_queue_receipt after insert on public.payments
  for each row execute function public.queue_receipt();

-- Queue a reminder for every current renter who still owes money. With
-- p_force = false it only runs on the reminder day and once per month.
create or replace function public.queue_due_reminders(p_force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_month date := date_trunc('month', v_today)::date;
  v_count integer;
begin
  if not p_force then
    if coalesce(setting('auto_reminder_enabled'), 'true') <> 'true' then return 0; end if;
    if extract(day from v_today)::int <> coalesce(nullif(setting('auto_reminder_day'), '')::int, 5) then return 0; end if;
  elsif auth.uid() is not null and not is_admin() then
    raise exception 'Not allowed';
  end if;

  insert into renter_messages (renter_id, tenancy_id, bill_id, kind, channel, status, auto, to_address, sent_by)
  select t.renter_id, t.id,
         (select bb.id from bill_balances bb where bb.tenancy_id = t.id and bb.balance > 0 order by bb.billing_month desc limit 1),
         'reminder', 'email', 'queued', true, trim(r.email), auth.uid()
  from tenancies t
  join renters r on r.id = t.renter_id
  where t.end_date is null
    and nullif(trim(r.email), '') is not null
    and (
      exists (select 1 from bill_balances bb where bb.tenancy_id = t.id and bb.balance > 0 and bb.due_date <= v_today)
      -- this month's bill not made yet (no meter reading) and nothing paid: rent is still due
      or (t.start_date < v_month
          and not exists (select 1 from bills b where b.tenancy_id = t.id and b.billing_month = v_month))
    )
    and not exists (
      select 1 from renter_messages m
      where m.tenancy_id = t.id and m.kind = 'reminder' and m.auto
        and m.created_at >= v_month and m.status in ('queued', 'sending', 'sent')
    );
  get diagnostics v_count = row_count;
  if v_count > 0 then perform flush_outbox(); end if;
  return v_count;
end;
$$;

revoke execute on function public.setting(text) from public, anon;
revoke execute on function public.flush_outbox() from public, anon;
revoke execute on function public.queue_receipt() from public, anon;
revoke execute on function public.queue_due_reminders(boolean) from public, anon;
grant execute on function public.flush_outbox() to authenticated;
grant execute on function public.queue_due_reminders(boolean) to authenticated;

-- Every day at 8 PM India time (14:30 UTC): reminders if it is the reminder day.
-- Every 15 minutes: retry anything still queued (e.g. after an outage).
select cron.unschedule(jobname) from cron.job where jobname in ('rent-reminders', 'flush-outbox');
select cron.schedule('rent-reminders', '30 14 * * *', $$select public.queue_due_reminders(false)$$);
select cron.schedule('flush-outbox', '*/15 * * * *',
  $$select public.flush_outbox() where exists (select 1 from public.renter_messages where status = 'queued')$$);

-- Settlement: the advance agreed at move-in counts as received unless advance
-- payments were recorded separately (most advances are only noted at move-in).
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
  coalesce(bl.balance, 0) - (case when coalesce(pa.advance_in, 0) > 0 then pa.advance_in else t.advance_amount end - coalesce(pa.advance_out, 0)) as net_due,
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
