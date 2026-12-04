-- Step 5: one list of all money in and out, used by the reports page.
-- Run this in the Supabase SQL editor after the earlier migration files.

create or replace view public.ledger with (security_invoker = true) as
select
  p.paid_on                    as entry_date,
  f.building_id,
  b.name                       as building_name,
  case p.purpose
    when 'bill' then 'rent_electricity'
    when 'advance' then 'advance_in'
    when 'advance_refund' then 'advance_out'
    else 'other_income'
  end                          as category,
  case when p.purpose = 'advance_refund' then -p.amount else p.amount end as amount,
  -- how a bill payment splits between rent and electricity, in proportion
  case when p.purpose = 'bill' and (bl.rent_amount + bl.electricity_amount + bl.other_amount) > 0
       then round(p.amount * bl.electricity_amount / (bl.rent_amount + bl.electricity_amount + bl.other_amount), 2)
       else 0 end              as electricity_part,
  p.mode::text                 as mode,
  r.full_name || ' · ' || f.label as description,
  p.id                         as source_id
from public.payments p
join public.tenancies t on t.id = p.tenancy_id
join public.flats f on f.id = t.flat_id
join public.buildings b on b.id = f.building_id
join public.renters r on r.id = t.renter_id
left join public.bills bl on bl.id = p.bill_id
union all
select
  e.spent_on,
  coalesce(e.building_id, fl.building_id),
  coalesce(b.name, 'General'),
  'expense_' || e.category::text,
  -e.amount,
  0,
  null,
  concat_ws(' · ', e.vendor, e.description, e.period_label),
  e.id
from public.expenses e
left join public.flats fl on fl.id = e.flat_id
left join public.buildings b on b.id = coalesce(e.building_id, fl.building_id);
