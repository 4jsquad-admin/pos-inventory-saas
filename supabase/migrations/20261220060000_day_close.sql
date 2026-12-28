-- End-of-day cash count: at closing, the cashier counts the drawer and the system compares it
-- with what should be there (opening float plus cash sales, less change given). The day is
-- then closed: no more sales or voids for that outlet and date until an owner or admin
-- reopens it. Every close and reopen is in the activity log.

create table public.day_closes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  business_date date not null,
  opening_float_centavos bigint not null check (opening_float_centavos >= 0),
  cash_sales_centavos bigint not null,
  expected_cash_centavos bigint not null,
  counted_cash_centavos bigint not null check (counted_cash_centavos >= 0),
  difference_centavos bigint generated always as (counted_cash_centavos - expected_cash_centavos) stored,
  -- Non-cash totals at the time of closing, by method, for the day's report.
  other_payments jsonb not null default '{}'::jsonb,
  sales_count integer not null,
  sales_total_centavos bigint not null,
  voids_count integer not null,
  -- The count by bill and coin, e.g. {"1000": 3, "500": 2, "coins": 4550}.
  denominations jsonb not null default '{}'::jsonb,
  note text,
  closed_by uuid default auth.uid(),
  closed_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, location_id, business_date),
  foreign key (organization_id, location_id) references public.locations(organization_id, id)
);

alter table public.day_closes enable row level security;
create policy day_closes_select on public.day_closes for select to authenticated
  using (public.is_member(organization_id));
-- Written only by close_day / reopen_day.

create trigger day_closes_activity after insert on public.day_closes
  for each row execute function public.log_activity();

-- The activity log names a close "<outlet> on <date>".
create or replace function public.activity_label(p_table text, r jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text;
begin
  case p_table
    when 'menu_prices' then
      select i.name || case when coalesce(r ->> 'variant', '') <> '' then ' ' || (r ->> 'variant') else '' end
             || ' at ' || l.name into v
        from items i, locations l
       where i.id = (r ->> 'item_id')::uuid and l.id = (r ->> 'location_id')::uuid;
    when 'memberships' then
      select coalesce(u.email, 'a user') || ' (' || (r ->> 'role') || ')' into v
        from (select 1) x left join auth.users u on u.id = (r ->> 'user_id')::uuid;
    when 'organization_invites' then
      v := (r ->> 'email') || ' (' || (r ->> 'role') || ')';
    when 'sales' then
      select 'Slip #' || (r ->> 'slip_no') || ' at ' || l.name into v from locations l where l.id = (r ->> 'location_id')::uuid;
    when 'stock_movements' then
      select i.name || ' × ' || trim(trailing '.' from trim(trailing '0' from abs((r ->> 'qty')::numeric)::text))
             || ' ' || i.unit || ' at ' || l.name into v
        from batches b join items i on i.id = b.item_id join locations l on l.id = b.location_id
       where b.id = (r ->> 'batch_id')::uuid;
    when 'day_closes' then
      select l.name || ' on ' || to_char((r ->> 'business_date')::date, 'Mon DD, YYYY') into v
        from locations l where l.id = (r ->> 'location_id')::uuid;
    else
      v := r ->> 'name';
  end case;
  return v;
end $$;

-- A closed day takes no more sales or voids.
create function public.assert_day_open() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from public.day_closes d
              where d.organization_id = new.organization_id and d.location_id = new.location_id
                and d.business_date = new.business_date) then
    raise exception 'This day is already closed at this outlet. Ask an owner or admin to reopen it.' using errcode = '22023';
  end if;
  return new;
end $$;

create trigger sales_day_open before insert on public.sales
  for each row execute function public.assert_day_open();
create trigger sales_void_day_open before update of status on public.sales
  for each row when (new.status = 'voided' and old.status <> 'voided') execute function public.assert_day_open();

-- What the day looks like so far: sales, voids, cash expected and other payments.
create function public.day_summary(p_location uuid, p_date date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  v jsonb;
begin
  perform public.assert_role(org, array['owner', 'admin', 'outlet_manager', 'cashier']);
  with s as (
    select * from sales where organization_id = org and location_id = p_location and business_date = p_date
  ), pay as (
    select p.method, sum(p.amount_centavos) as amt
      from sale_payments p join s on s.id = p.sale_id
     where s.status = 'completed'
     group by p.method
  )
  select jsonb_build_object(
    'sales_count', (select count(*) from s where status = 'completed'),
    'sales_total_centavos', (select coalesce(sum(total_centavos), 0) from s where status = 'completed'),
    'discount_centavos', (select coalesce(sum(discount_centavos), 0) from s where status = 'completed'),
    'voids_count', (select count(*) from s where status = 'voided'),
    'voids_total_centavos', (select coalesce(sum(total_centavos), 0) from s where status = 'voided'),
    -- Cash kept: cash taken minus the change handed back.
    'cash_sales_centavos', coalesce((select amt from pay where method = 'cash'), 0)
                           - (select coalesce(sum(change_centavos), 0) from s where status = 'completed'),
    'other_payments', coalesce((select jsonb_object_agg(method, amt) from pay where method <> 'cash'), '{}'::jsonb)
  ) into v;
  return v;
end $$;

-- Counts the drawer and closes the day. Cashiers and managers can close; the count can't be
-- changed afterwards, only reopened (which removes it) by an owner or admin.
create function public.close_day(
  p_location uuid, p_date date, p_opening_float bigint, p_counted bigint,
  p_denominations jsonb default '{}'::jsonb, p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  sm jsonb;
  expected bigint;
  new_id uuid;
begin
  perform public.assert_role(org, array['owner', 'admin', 'outlet_manager', 'cashier']);
  if (select type from locations where id = p_location) <> 'outlet' then
    raise exception 'Only outlets have a till to close' using errcode = '22023';
  end if;
  if p_date > public.location_today(p_location) then
    raise exception 'You can''t close a day that hasn''t started' using errcode = '22023';
  end if;
  if coalesce(p_opening_float, -1) < 0 or coalesce(p_counted, -1) < 0 then
    raise exception 'Enter the opening float and the cash counted' using errcode = '22023';
  end if;
  -- Hold the outlet so no sale slips in between the summary and the close.
  perform 1 from locations where id = p_location for update;
  if exists (select 1 from day_closes where organization_id = org and location_id = p_location and business_date = p_date) then
    raise exception 'This day is already closed' using errcode = '22023';
  end if;

  sm := public.day_summary(p_location, p_date);
  expected := p_opening_float + (sm ->> 'cash_sales_centavos')::bigint;
  if p_counted <> expected and coalesce(trim(p_note), '') = '' then
    raise exception 'The cash is % by PHP %. Add a note explaining why.',
      case when p_counted < expected then 'short' else 'over' end,
      to_char(abs(p_counted - expected) / 100.0, 'FM999,999,990.00')
      using errcode = '22023';
  end if;

  insert into day_closes(organization_id, location_id, business_date, opening_float_centavos, cash_sales_centavos,
                         expected_cash_centavos, counted_cash_centavos, other_payments, sales_count,
                         sales_total_centavos, voids_count, denominations, note)
    values (org, p_location, p_date, p_opening_float, (sm ->> 'cash_sales_centavos')::bigint, expected, p_counted,
            sm -> 'other_payments', (sm ->> 'sales_count')::integer, (sm ->> 'sales_total_centavos')::bigint,
            (sm ->> 'voids_count')::integer, coalesce(p_denominations, '{}'::jsonb), nullif(trim(p_note), ''))
    returning id into new_id;
  return new_id;
end $$;

-- Undo a close, e.g. to record a late sale. The old count stays in the activity log.
create function public.reopen_day(p_close uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d day_closes%rowtype;
begin
  select * into d from day_closes where id = p_close for update;
  if not found or not public.is_member(d.organization_id) then
    raise exception 'Closing not found' using errcode = '22023';
  end if;
  perform public.assert_role(d.organization_id, array['owner', 'admin']);
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required to reopen a day' using errcode = '22023';
  end if;
  delete from day_closes where id = d.id;
  insert into activity_log(organization_id, actor_id, action, entity, entity_id, label, details)
    values (d.organization_id, auth.uid(), 'reopen', 'day_close', d.id,
            public.activity_label('day_closes', to_jsonb(d)), jsonb_build_object('reason', trim(p_reason)));
end $$;

revoke all on function public.day_summary(uuid, date) from public;
revoke all on function public.close_day(uuid, date, bigint, bigint, jsonb, text) from public;
revoke all on function public.reopen_day(uuid, text) from public;
grant execute on function public.day_summary(uuid, date) to authenticated;
grant execute on function public.close_day(uuid, date, bigint, bigint, jsonb, text) to authenticated;
grant execute on function public.reopen_day(uuid, text) to authenticated;
