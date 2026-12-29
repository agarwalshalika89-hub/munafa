-- Demo data for Raju, the demo vendor. Run once in the Supabase SQL editor
-- (running it again is safe).
--
-- * The 6 days before today get entries; today stays empty. "Today" is the
--   date in India, as in the app: Supabase's current_date is UTC, which is
--   still yesterday in India until 5:30 am.
-- * Udhaar and tips still come from the first version of reset_demo(), which
--   is kept as reset_demo_base(). Udhaar dates move so the newest is yesterday.
-- * The goal is "School fees", ₹15,000.

begin;

-- Keep the first version, once.
do $$
begin
  if to_regprocedure('public.reset_demo_base()') is null then
    alter function public.reset_demo() rename to reset_demo_base;
  end if;
end $$;

create or replace function public.reset_demo()
returns void
language plpgsql
set search_path = public
as $$
declare
  raju constant uuid := '00000000-0000-0000-0000-000000000001';
  today constant date := (now() at time zone 'Asia/Kolkata')::date;
  move_by integer;
begin
  -- Clears the demo and puts back udhaar and tips (and the old fixed-date entries).
  perform public.reset_demo_base();

  -- Drop the fixed-date sales and costs; keep udhaar.
  delete from public.entries
  where vendor_id = raju
    and type in ('sale', 'stock_purchase', 'running_cost', 'wastage');

  -- Move udhaar so the newest is yesterday, keeping the gaps between dates.
  select (today - 1) - max(entry_date) into move_by
  from public.entries where vendor_id = raju;

  update public.entries
  set entry_date = entry_date + move_by
  where vendor_id = raju and move_by <> 0;

  -- Profits: 930, 1080, 920, 1150, 860, 1010.
  insert into public.entries (vendor_id, entry_date, type, item, amount, source) values
    (raju, today - 6, 'sale',           null,             1450, 'typed'),
    (raju, today - 6, 'stock_purchase', 'aloo',            300, 'typed'),
    (raju, today - 6, 'stock_purchase', 'tel',             130, 'typed'),
    (raju, today - 6, 'stock_purchase', 'dhaniya-pudina',   40, 'typed'),
    (raju, today - 6, 'running_cost',   'auto',             50, 'typed'),

    (raju, today - 5, 'sale',           null,             1600, 'typed'),
    (raju, today - 5, 'stock_purchase', 'aloo',            290, 'typed'),
    (raju, today - 5, 'stock_purchase', 'tel',             140, 'typed'),
    (raju, today - 5, 'stock_purchase', 'dhaniya-pudina',   40, 'typed'),
    (raju, today - 5, 'running_cost',   'auto',             50, 'typed'),

    (raju, today - 4, 'sale',           null,             1400, 'typed'),
    (raju, today - 4, 'stock_purchase', 'aloo',            280, 'typed'),
    (raju, today - 4, 'stock_purchase', 'tel',             110, 'typed'),
    (raju, today - 4, 'stock_purchase', 'dhaniya-pudina',   40, 'typed'),
    (raju, today - 4, 'running_cost',   'auto',             50, 'typed'),

    (raju, today - 3, 'sale',           null,             1700, 'typed'),
    (raju, today - 3, 'stock_purchase', 'aloo',            320, 'typed'),
    (raju, today - 3, 'stock_purchase', 'tel',             140, 'typed'),
    (raju, today - 3, 'stock_purchase', 'dhaniya-pudina',   40, 'typed'),
    (raju, today - 3, 'running_cost',   'auto',             50, 'typed'),

    (raju, today - 2, 'sale',           null,             1350, 'typed'),
    (raju, today - 2, 'stock_purchase', 'aloo',            280, 'typed'),
    (raju, today - 2, 'stock_purchase', 'tel',             120, 'typed'),
    (raju, today - 2, 'stock_purchase', 'dhaniya-pudina',   40, 'typed'),
    (raju, today - 2, 'running_cost',   'auto',             50, 'typed'),

    (raju, today - 1, 'sale',           null,             1500, 'typed'),
    (raju, today - 1, 'stock_purchase', 'aloo',            290, 'typed'),
    (raju, today - 1, 'stock_purchase', 'tel',             110, 'typed'),
    (raju, today - 1, 'stock_purchase', 'dhaniya-pudina',   40, 'typed'),
    (raju, today - 1, 'running_cost',   'auto',             50, 'typed');

  update public.vendors
  set goal_text = 'School fees', goal_amount = 15000
  where id = raju;
end;
$$;

-- Only the server (secret key) may reset the demo, never the browser.
revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;
revoke all on function public.reset_demo_base() from public, anon, authenticated;
grant execute on function public.reset_demo_base() to service_role;

select public.reset_demo();

commit;

-- Check: 6 rows, profits 930, 1080, 920, 1150, 860, 1010, and none for today.
select entry_date, sales, costs, profit
from public.daily_totals
where vendor_id = '00000000-0000-0000-0000-000000000001' and sales > 0
order by entry_date;
