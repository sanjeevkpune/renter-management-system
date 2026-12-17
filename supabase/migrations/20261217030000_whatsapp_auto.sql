-- Step 6c: a switch for automatic WhatsApp (WhatsApp Business Cloud API).
--
-- setting whatsapp_mode:
--   'manual'    (default) the app opens WhatsApp with the message ready and an
--               admin taps Send. Free.
--   'automatic' reminders (on the reminder day, 8 PM) and receipts (as soon as
--               a payment is saved) are queued as WhatsApp messages and sent by
--               the send-messages Edge Function through Meta's API. Needs the
--               WHATSAPP_* secrets and two approved templates (see README).
-- The optional email copies (auto_reminder_enabled / auto_receipt_enabled)
-- keep working as before, next to either mode.

insert into public.app_settings (key, value) values ('whatsapp_mode', 'manual')
on conflict do nothing;

create or replace function public.queue_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_renter uuid;
  v_email text;
  v_phone text;
  v_queued boolean := false;
begin
  select r.id, nullif(trim(r.email), ''), nullif(trim(coalesce(r.whatsapp, r.phone)), '')
    into v_renter, v_email, v_phone
  from tenancies t join renters r on r.id = t.renter_id where t.id = new.tenancy_id;

  if coalesce(setting('whatsapp_mode'), 'manual') = 'automatic' and v_phone is not null
     and new.purpose <> 'advance_refund' then
    insert into renter_messages (renter_id, tenancy_id, bill_id, payment_id, kind, channel, status, auto, to_address, sent_by)
    values (v_renter, new.tenancy_id, new.bill_id, new.id, 'receipt', 'whatsapp', 'queued', true, v_phone, null);
    v_queued := true;
  end if;
  if coalesce(setting('auto_receipt_enabled'), 'false') = 'true' and v_email is not null then
    insert into renter_messages (renter_id, tenancy_id, bill_id, payment_id, kind, channel, status, auto, to_address, sent_by)
    values (v_renter, new.tenancy_id, new.bill_id, new.id, 'receipt', 'email', 'queued', true, v_email, null);
    v_queued := true;
  end if;
  if v_queued then perform flush_outbox(); end if;
  return new;
end;
$$;

-- Queue a reminder for every current renter who still owes money, on every
-- channel that is switched on. With p_force = false it only runs on the
-- reminder day; each channel goes at most once a month per renter.
create or replace function public.queue_due_reminders(p_force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_month date := date_trunc('month', v_today)::date;
  v_whatsapp boolean := coalesce(setting('whatsapp_mode'), 'manual') = 'automatic';
  v_email boolean := coalesce(setting('auto_reminder_enabled'), 'false') = 'true';
  v_count integer := 0;
  v_n integer;
begin
  if not p_force then
    if not (v_whatsapp or v_email) then return 0; end if;
    if extract(day from v_today)::int <> coalesce(nullif(setting('auto_reminder_day'), '')::int, 5) then return 0; end if;
  elsif auth.uid() is not null and not is_admin() then
    raise exception 'Not allowed';
  end if;

  with due as (
    select t.id as tenancy_id, t.renter_id,
           nullif(trim(r.email), '') as email,
           nullif(trim(coalesce(r.whatsapp, r.phone)), '') as phone,
           (select bb.id from bill_balances bb where bb.tenancy_id = t.id and bb.balance > 0
             order by bb.billing_month desc limit 1) as bill_id
    from tenancies t
    join renters r on r.id = t.renter_id
    where t.end_date is null
      and (
        exists (select 1 from bill_balances bb where bb.tenancy_id = t.id and bb.balance > 0 and bb.due_date <= v_today)
        or (t.start_date < v_month
            and not exists (select 1 from bills b where b.tenancy_id = t.id and b.billing_month = v_month))
      )
  ), targets as (
    select d.*, 'whatsapp'::text as channel, d.phone as to_address from due d where v_whatsapp and d.phone is not null
    union all
    select d.*, 'email'::text, d.email from due d where v_email and d.email is not null
  )
  insert into renter_messages (renter_id, tenancy_id, bill_id, kind, channel, status, auto, to_address, sent_by)
  select x.renter_id, x.tenancy_id, x.bill_id, 'reminder', x.channel, 'queued', true, x.to_address, auth.uid()
  from targets x
  where not exists (
    select 1 from renter_messages m
    where m.tenancy_id = x.tenancy_id and m.kind = 'reminder' and m.auto and m.channel = x.channel
      and m.created_at >= v_month and m.status in ('queued', 'sending', 'sent')
  );
  get diagnostics v_n = row_count;
  v_count := v_count + v_n;
  if v_count > 0 then perform flush_outbox(); end if;
  return v_count;
end;
$$;

revoke execute on function public.queue_receipt() from public, anon;
revoke execute on function public.queue_due_reminders(boolean) from public, anon;
grant execute on function public.queue_due_reminders(boolean) to authenticated;
