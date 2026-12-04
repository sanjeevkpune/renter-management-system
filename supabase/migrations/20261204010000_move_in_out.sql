-- Step 2: move-in / move-out in one safe step each.
-- Run this in the Supabase SQL editor after the initial schema.

alter table public.tenancies add column if not exists end_meter_reading numeric(12,2);

-- Current renter of each flat (null columns when nobody lives there).
create or replace view public.flat_overview with (security_invoker = true) as
select
  f.*,
  b.name              as building_name,
  t.id                as tenancy_id,
  t.start_date,
  t.monthly_rent,
  t.advance_amount,
  t.due_day,
  r.id                as renter_id,
  r.full_name         as renter_name,
  r.phone             as renter_phone,
  r.whatsapp          as renter_whatsapp
from public.flats f
join public.buildings b on b.id = f.building_id
left join public.tenancies t on t.flat_id = f.id and t.end_date is null
left join public.renters r on r.id = t.renter_id;

-- Move a renter into a vacant flat. Pass p_renter_id for an existing renter,
-- or a name (and phone) to create a new one. Returns the new tenancy id.
create or replace function public.move_in(
  p_flat_id uuid,
  p_start_date date,
  p_monthly_rent numeric,
  p_advance_amount numeric default 0,
  p_start_meter_reading numeric default 0,
  p_due_day smallint default 5,
  p_renter_id uuid default null,
  p_renter_name text default null,
  p_renter_phone text default null,
  p_renter_whatsapp text default null,
  p_notes text default null
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_renter uuid := p_renter_id;
  v_tenancy uuid;
  v_status flat_status;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  select status into v_status from flats where id = p_flat_id for update;
  if v_status is null then raise exception 'Flat not found'; end if;
  if exists (select 1 from tenancies where flat_id = p_flat_id and end_date is null) then
    raise exception 'This flat already has a renter. Move them out first.';
  end if;
  if v_renter is null then
    if coalesce(trim(p_renter_name), '') = '' then raise exception 'Renter name is required'; end if;
    insert into renters (full_name, phone, whatsapp)
    values (trim(p_renter_name), nullif(trim(p_renter_phone), ''), nullif(trim(coalesce(p_renter_whatsapp, p_renter_phone)), ''))
    returning id into v_renter;
  end if;
  insert into tenancies (flat_id, renter_id, start_date, monthly_rent, advance_amount, start_meter_reading, due_day, notes)
  values (p_flat_id, v_renter, p_start_date, p_monthly_rent, coalesce(p_advance_amount, 0), coalesce(p_start_meter_reading, 0), coalesce(p_due_day, 5), p_notes)
  returning id into v_tenancy;
  update flats set status = 'let' where id = p_flat_id;
  return v_tenancy;
end;
$$;

-- End a tenancy. The flat becomes vacant (or owner occupied if asked).
create or replace function public.move_out(
  p_tenancy_id uuid,
  p_end_date date,
  p_end_meter_reading numeric default null,
  p_flat_status flat_status default 'vacant',
  p_notes text default null
) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_flat uuid;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  update tenancies
     set end_date = p_end_date,
         end_meter_reading = p_end_meter_reading,
         notes = case when p_notes is null or p_notes = '' then notes else concat_ws(E'\n', notes, p_notes) end
   where id = p_tenancy_id and end_date is null
  returning flat_id into v_flat;
  if v_flat is null then raise exception 'This tenancy has already ended or does not exist'; end if;
  update flats set status = p_flat_status where id = v_flat;
end;
$$;
