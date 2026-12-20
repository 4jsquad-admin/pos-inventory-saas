-- Outlet POS: menu prices per outlet, near-expiry discount rules, sales, payments and voids.
-- The database prices every sale itself (the till only sends items and quantities), so a
-- discount can't be typed in at the counter and every peso is traceable to a rule.
-- Receipts are numbered per outlet as "order slips" until the BIR receipt rules are settled.

-- Menu attributes on items ------------------------------------------------------------------

alter table public.items
  -- Badges on the till and menu, e.g. a cafe's "Crowd's Favorite" and "Must Try!".
  add column tags text[] not null default '{}'
    check (tags <@ array['crowd_favorite', 'must_try', 'best_with_oatmilk']::text[]),
  -- An add-on is an extra sold with another item (oat milk, extra shot, chicken on a salad).
  add column is_addon boolean not null default false,
  -- The categories an add-on is offered with; empty means every category.
  add column addon_for text[] not null default '{}';

-- Menu prices per outlet ------------------------------------------------------------------

create table public.menu_prices (
  organization_id uuid not null,
  location_id uuid not null,
  item_id uuid not null,
  -- Size or other variant with its own price, e.g. '12oz' or '16oz'; '' when there is one price.
  variant text not null default '',
  price_centavos bigint not null check (price_centavos >= 0),
  -- Discounts never take the price below this.
  price_floor_centavos bigint not null default 0 check (price_floor_centavos >= 0),
  is_available boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (organization_id, location_id, item_id, variant),
  foreign key (organization_id, location_id) references public.locations(organization_id, id) on delete cascade,
  foreign key (organization_id, item_id) references public.items(organization_id, id) on delete cascade,
  check (price_floor_centavos <= price_centavos)
);

-- Discount rules (mirror of packages/domain/src/discounts.ts) -------------------------------

create table public.discount_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Null means every outlet.
  location_id uuid,
  name text not null,
  -- The rule matches by item when item_id is set, otherwise by category.
  item_id uuid,
  category text,
  trigger_kind text not null check (trigger_kind in ('hours_before_close', 'days_before_expiry')),
  hours numeric(4,2) check (hours is null or hours > 0),
  days integer check (days is null or days >= 0),
  from_time time,
  percent integer not null check (percent between 1 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, location_id) references public.locations(organization_id, id) on delete cascade,
  foreign key (organization_id, item_id) references public.items(organization_id, id) on delete cascade,
  check (item_id is not null or category is not null),
  check ((trigger_kind = 'hours_before_close' and hours is not null)
      or (trigger_kind = 'days_before_expiry' and days is not null))
);

-- Sales -----------------------------------------------------------------------------------

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  slip_no integer not null,
  business_date date not null,
  status text not null default 'completed' check (status in ('completed', 'voided')),
  subtotal_centavos bigint not null check (subtotal_centavos >= 0),
  discount_centavos bigint not null check (discount_centavos >= 0),
  total_centavos bigint not null check (total_centavos >= 0),
  paid_centavos bigint not null check (paid_centavos >= 0),
  change_centavos bigint not null default 0 check (change_centavos >= 0),
  -- Set by the till so a retried checkout (bad signal, double tap) can't record the sale twice.
  client_ref uuid,
  note text,
  sold_at timestamptz not null default now(),
  sold_by uuid default auth.uid(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  unique (organization_id, id),
  unique (organization_id, location_id, slip_no),
  unique (organization_id, client_ref),
  foreign key (organization_id, location_id) references public.locations(organization_id, id),
  check (total_centavos = subtotal_centavos - discount_centavos),
  check (paid_centavos - change_centavos = total_centavos)
);
create index sales_day_idx on public.sales(organization_id, location_id, business_date);

-- One row per item per batch used, so cost and the discount reason travel with each unit.
create table public.sale_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  sale_id uuid not null,
  item_id uuid not null,
  variant text not null default '',
  batch_id uuid,
  qty numeric(12,3) not null check (qty > 0),
  list_price_centavos bigint not null check (list_price_centavos >= 0),
  unit_price_centavos bigint not null check (unit_price_centavos >= 0),
  discount_rule_id uuid,
  discount_percent integer not null default 0 check (discount_percent between 0 and 100),
  line_total_centavos bigint not null check (line_total_centavos >= 0),
  unit_cost_centavos bigint not null default 0 check (unit_cost_centavos >= 0),
  expiry_date date,
  foreign key (organization_id, sale_id) references public.sales(organization_id, id) on delete cascade,
  foreign key (organization_id, item_id) references public.items(organization_id, id),
  foreign key (organization_id, batch_id) references public.batches(organization_id, id),
  foreign key (organization_id, discount_rule_id) references public.discount_rules(organization_id, id)
);
create index sale_lines_sale_idx on public.sale_lines(organization_id, sale_id);

create table public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  sale_id uuid not null,
  method text not null check (method in ('cash', 'gcash', 'maya', 'card', 'bank_transfer')),
  amount_centavos bigint not null check (amount_centavos > 0),
  reference text,
  foreign key (organization_id, sale_id) references public.sales(organization_id, id) on delete cascade
);

-- Pricing -----------------------------------------------------------------------------------

-- Local date and time at a location.
create function public.location_now(p_location uuid) returns timestamp
language sql stable security definer set search_path = public as $$
  select now() at time zone l.timezone from locations l where l.id = p_location;
$$;

-- Price of one unit of an item from a batch with this expiry date, at the given local time.
-- Same rules as discountedPrice() in packages/domain: the biggest matching discount wins,
-- expired stock gets no discount (it can't be sold), and the price never drops below the floor.
create function public.unit_price(
  p_org uuid, p_location uuid, p_item uuid, p_variant text, p_expiry date, p_local timestamp
) returns table (list_price bigint, price bigint, rule_id uuid, percent integer)
language plpgsql stable security definer set search_path = public as $$
declare
  mp menu_prices%rowtype;
  cat text;
  closing time;
  today date := p_local::date;
  now_min numeric := extract(epoch from p_local::time) / 60;
  days_left integer;
  best record;
  raw numeric;
begin
  select * into mp from menu_prices m
   where m.organization_id = p_org and m.location_id = p_location and m.item_id = p_item
     and m.variant = coalesce(p_variant, '');
  if not found then
    raise exception 'This item or size has no price at this outlet' using errcode = '22023';
  end if;
  select i.category into cat from items i where i.id = p_item;
  select l.closing_time into closing from locations l where l.id = p_location;
  list_price := mp.price_centavos;
  price := mp.price_centavos; rule_id := null; percent := 0;

  if p_expiry is null then return next; return; end if;
  days_left := p_expiry - today;
  if days_left < 0 then return next; return; end if;

  select r.id, r.percent into best
    from discount_rules r
   where r.organization_id = p_org and r.is_active
     and (r.location_id is null or r.location_id = p_location)
     and case when r.item_id is not null then r.item_id = p_item else r.category = cat end
     and case r.trigger_kind
           when 'hours_before_close' then
             days_left = 0 and closing is not null
             and now_min >= extract(epoch from closing) / 60 - r.hours * 60
           else
             days_left <= r.days
             and (r.from_time is null or days_left <> r.days
                  or now_min >= extract(epoch from r.from_time) / 60)
         end
   order by r.percent desc, r.created_at
   limit 1;
  if best.id is null then return next; return; end if;

  raw := round(mp.price_centavos * (100 - best.percent) / 100.0);
  if raw < mp.price_floor_centavos then
    if mp.price_floor_centavos >= mp.price_centavos then return next; return; end if;
    price := mp.price_floor_centavos;
    rule_id := best.id;
    percent := round((mp.price_centavos - mp.price_floor_centavos) * 100.0 / mp.price_centavos);
  else
    price := raw; rule_id := best.id; percent := best.percent;
  end if;
  return next;
end;
$$;

-- Read-only first-expiring-first plan: which batches a sale of p_qty would use.
create function public.fifo_plan(p_org uuid, p_location uuid, p_item uuid, p_qty numeric, p_on_date date)
returns table (batch_id uuid, qty numeric, unit_cost_centavos bigint, expiry_date date)
language plpgsql stable security definer set search_path = public as $$
declare
  remaining numeric := p_qty;
  b record;
begin
  for b in
    select x.id, x.qty_remaining, x.unit_cost_centavos, x.expiry_date
      from batches x
     where x.organization_id = p_org and x.location_id = p_location and x.item_id = p_item
       and x.qty_remaining > 0 and (x.expiry_date is null or x.expiry_date >= p_on_date)
     order by x.expiry_date nulls last, x.made_date, x.created_at
  loop
    exit when remaining <= 0;
    batch_id := b.id; qty := least(b.qty_remaining, remaining);
    unit_cost_centavos := b.unit_cost_centavos; expiry_date := b.expiry_date;
    remaining := remaining - qty;
    return next;
  end loop;
  if remaining > 0 then
    raise exception 'Not enough stock: short by %', remaining using errcode = '23514';
  end if;
end;
$$;

-- Made-to-order items (type 'menu', e.g. a latte) don't hold stock; everything else sells
-- from batches at the outlet.
create function public.item_holds_stock(p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select type <> 'menu' from items where id = p_item;
$$;

-- Checks a cart and merges repeated items of the same size.
-- p_lines: [{"item_id": "...", "variant": "16oz", "qty": 2}, ...]; variant may be left out.
create function public.cart_lines(p_lines jsonb) returns table (item_id uuid, variant text, qty numeric)
language plpgsql immutable as $$
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'The cart is empty' using errcode = '22023';
  end if;
  return query
    select (l ->> 'item_id')::uuid, coalesce(l ->> 'variant', ''), sum((l ->> 'qty')::numeric)
      from jsonb_array_elements(p_lines) l
     group by 1, 2;
  if exists (select 1 from jsonb_array_elements(p_lines) l where coalesce((l ->> 'qty')::numeric, 0) <= 0) then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;
end;
$$;

-- What a cart would cost right now, line by line, without selling anything. The till shows this.
create function public.quote_sale(p_location uuid, p_lines jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  local_now timestamp := public.location_now(p_location);
  c record; s record; p record;
  slices jsonb;
  lines jsonb := '[]'::jsonb;
  subtotal bigint := 0; total bigint := 0;
begin
  perform public.assert_role(org, array['owner', 'admin', 'outlet_manager', 'cashier', 'sales']);
  for c in select * from public.cart_lines(p_lines) loop
    if public.item_holds_stock(c.item_id) then
      select jsonb_agg(to_jsonb(f)) into slices
        from public.fifo_plan(org, p_location, c.item_id, c.qty, local_now::date) f;
    else
      slices := jsonb_build_array(jsonb_build_object('qty', c.qty));
    end if;
    for s in select * from jsonb_to_recordset(slices) as x(batch_id uuid, qty numeric, expiry_date date) loop
      select * into p from public.unit_price(org, p_location, c.item_id, c.variant, s.expiry_date, local_now);
      lines := lines || jsonb_build_object(
        'item_id', c.item_id, 'variant', c.variant, 'qty', s.qty, 'expiry_date', s.expiry_date,
        'list_price_centavos', p.list_price, 'unit_price_centavos', p.price,
        'discount_percent', p.percent, 'discount_rule_id', p.rule_id,
        'line_total_centavos', round(s.qty * p.price));
      subtotal := subtotal + round(s.qty * p.list_price);
      total := total + round(s.qty * p.price);
    end loop;
  end loop;
  return jsonb_build_object('lines', lines, 'subtotal_centavos', subtotal,
                            'discount_centavos', subtotal - total, 'total_centavos', total);
end;
$$;

-- Records a sale: prices it, takes stock first-expiring-first and stores the payments.
-- p_payments: [{"method": "cash", "amount_centavos": 50000}, {"method": "gcash", "amount_centavos": 12000, "reference": "..."}]
-- Only cash may be more than what is owed; the extra is the change.
create function public.record_sale(
  p_location uuid, p_lines jsonb, p_payments jsonb, p_client_ref uuid default null, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  local_now timestamp := public.location_now(p_location);
  existing sales%rowtype;
  sale_id uuid := gen_random_uuid();
  next_no integer;
  c record; s record; p record; pay jsonb;
  slices jsonb;
  subtotal bigint := 0; total bigint := 0;
  cash bigint := 0; other bigint := 0; amt bigint;
  line_rows jsonb := '[]'::jsonb;
  l jsonb;
begin
  perform public.assert_role(org, array['owner', 'admin', 'outlet_manager', 'cashier', 'sales']);
  if (select type from locations where id = p_location) <> 'outlet' then
    raise exception 'Sales are recorded at outlets' using errcode = '22023';
  end if;

  if p_client_ref is not null then
    select * into existing from sales where organization_id = org and client_ref = p_client_ref;
    if found then
      return jsonb_build_object('sale_id', existing.id, 'slip_no', existing.slip_no,
                                'total_centavos', existing.total_centavos, 'change_centavos', existing.change_centavos,
                                'duplicate', true);
    end if;
  end if;

  -- One sale at a time per outlet keeps slip numbers gap-free.
  perform 1 from locations where id = p_location for update;
  select coalesce(max(slip_no), 0) + 1 into next_no from sales where organization_id = org and location_id = p_location;

  for c in select * from public.cart_lines(p_lines) loop
    if not coalesce((select is_available from menu_prices
                      where organization_id = org and location_id = p_location and item_id = c.item_id
                        and variant = c.variant), true) then
      raise exception 'An item in the cart is not available today' using errcode = '22023';
    end if;
    if public.item_holds_stock(c.item_id) then
      select jsonb_agg(to_jsonb(f)) into slices
        from public.consume_fifo(org, p_location, c.item_id, c.qty, 'sell', null, 'sales', sale_id, local_now::date) f;
    else
      slices := jsonb_build_array(jsonb_build_object('qty', c.qty, 'unit_cost_centavos',
                  (select cost_centavos from items where id = c.item_id and organization_id = org)));
    end if;
    for s in select * from jsonb_to_recordset(slices)
                        as x(batch_id uuid, qty numeric, unit_cost_centavos bigint, expiry_date date) loop
      select * into p from public.unit_price(org, p_location, c.item_id, c.variant, s.expiry_date, local_now);
      line_rows := line_rows || jsonb_build_object(
        'item_id', c.item_id, 'variant', c.variant, 'batch_id', s.batch_id, 'qty', s.qty, 'list', p.list_price, 'price', p.price,
        'rule', p.rule_id, 'percent', p.percent, 'total', round(s.qty * p.price),
        'cost', s.unit_cost_centavos, 'expiry', s.expiry_date);
      subtotal := subtotal + round(s.qty * p.list_price);
      total := total + round(s.qty * p.price);
    end loop;
  end loop;

  if jsonb_typeof(p_payments) is distinct from 'array' then
    raise exception 'Add a payment' using errcode = '22023';
  end if;
  for pay in select * from jsonb_array_elements(p_payments) loop
    amt := (pay ->> 'amount_centavos')::bigint;
    if amt is null or amt <= 0 then
      raise exception 'Payment amounts must be more than zero' using errcode = '22023';
    end if;
    if pay ->> 'method' = 'cash' then cash := cash + amt; else other := other + amt; end if;
  end loop;
  if other > total then
    raise exception 'Card and e-wallet payments are more than the total' using errcode = '22023';
  end if;
  if cash + other < total then
    raise exception 'Payment is short by PHP %', to_char((total - cash - other) / 100.0, 'FM999,999,990.00')
      using errcode = '22023';
  end if;

  insert into sales(id, organization_id, location_id, slip_no, business_date, subtotal_centavos, discount_centavos,
                    total_centavos, paid_centavos, change_centavos, client_ref, note, sold_by)
    values (sale_id, org, p_location, next_no, local_now::date, subtotal, subtotal - total, total,
            cash + other, cash + other - total, p_client_ref, p_note, auth.uid());

  for l in select * from jsonb_array_elements(line_rows) loop
    insert into sale_lines(organization_id, sale_id, item_id, variant, batch_id, qty, list_price_centavos, unit_price_centavos,
                           discount_rule_id, discount_percent, line_total_centavos, unit_cost_centavos, expiry_date)
      values (org, sale_id, (l ->> 'item_id')::uuid, l ->> 'variant', (l ->> 'batch_id')::uuid, (l ->> 'qty')::numeric,
              (l ->> 'list')::bigint, (l ->> 'price')::bigint, (l ->> 'rule')::uuid, (l ->> 'percent')::integer,
              (l ->> 'total')::bigint, coalesce((l ->> 'cost')::bigint, 0), (l ->> 'expiry')::date);
  end loop;

  insert into sale_payments(organization_id, sale_id, method, amount_centavos, reference)
    select org, sale_id, x ->> 'method', (x ->> 'amount_centavos')::bigint, nullif(trim(x ->> 'reference'), '')
      from jsonb_array_elements(p_payments) x;

  return jsonb_build_object('sale_id', sale_id, 'slip_no', next_no, 'total_centavos', total,
                            'change_centavos', cash + other - total, 'duplicate', false);
end;
$$;

-- Voids a sale from today and puts its stock back in the batches it came from. Managers only.
create function public.void_sale(p_sale uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s sales%rowtype;
  l record;
begin
  select * into s from sales where id = p_sale for update;
  if not found or not public.is_member(s.organization_id) then
    raise exception 'Sale not found' using errcode = '22023';
  end if;
  perform public.assert_role(s.organization_id, array['owner', 'admin', 'outlet_manager']);
  if s.status = 'voided' then
    raise exception 'This sale is already voided' using errcode = '22023';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required to void a sale' using errcode = '22023';
  end if;
  if s.business_date <> public.location_today(s.location_id) then
    raise exception 'Only today''s sales can be voided' using errcode = '22023';
  end if;

  for l in select batch_id, sum(qty) as qty from sale_lines where sale_id = s.id and batch_id is not null group by batch_id loop
    insert into stock_movements(organization_id, batch_id, type, qty, reason, ref_table, ref_id)
      values (s.organization_id, l.batch_id, 'adjust', l.qty, 'Void: ' || trim(p_reason), 'sales', s.id);
  end loop;

  update sales set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = s.id;
  insert into activity_log(organization_id, actor_id, action, entity, entity_id, details)
    values (s.organization_id, auth.uid(), 'void', 'sale', s.id, jsonb_build_object('reason', trim(p_reason)));
end;
$$;

-- The till's menu: each available item at an outlet with its sizes and prices, tags, whether
-- it is an add-on, how many can be sold, and how many are on a near-expiry deal right now.
-- Deals are priced on the item's cheapest size.
create function public.pos_menu(p_location uuid)
returns table (item_id uuid, name text, category text, unit text, holds_stock boolean,
               tags text[], is_addon boolean, addon_for text[], variants jsonb,
               list_price_centavos bigint, qty_available numeric, deal_qty numeric,
               deal_price_centavos bigint, deal_percent integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  org uuid := public.location_org(p_location);
  local_now timestamp := public.location_now(p_location);
begin
  perform public.assert_role(org, array['owner', 'admin', 'outlet_manager', 'cashier', 'sales']);
  return query
  with menu as (
    select m.item_id,
           jsonb_agg(jsonb_build_object('variant', m.variant, 'price_centavos', m.price_centavos)
                     order by m.price_centavos, m.variant) as variants,
           min(m.price_centavos) as min_price,
           (array_agg(m.variant order by m.price_centavos, m.variant))[1] as base_variant,
           min(m.sort_order) as sort_order
      from menu_prices m
     where m.organization_id = org and m.location_id = p_location and m.is_available
     group by m.item_id
  ), stock as (
    select b.item_id, b.expiry_date, sum(b.qty_remaining) as q
      from batches b
      join menu x on x.item_id = b.item_id
     where b.organization_id = org and b.location_id = p_location and b.qty_remaining > 0
       and (b.expiry_date is null or b.expiry_date >= local_now::date)
     group by b.item_id, b.expiry_date
  ), priced as (
    select s.item_id, s.q, p.price, p.percent
      from stock s
      join menu x on x.item_id = s.item_id
      cross join lateral public.unit_price(org, p_location, s.item_id, x.base_variant, s.expiry_date, local_now) p
  )
  select i.id, i.name, i.category, i.unit, i.type <> 'menu', i.tags, i.is_addon, i.addon_for,
         x.variants, x.min_price,
         case when i.type = 'menu' then null
              else coalesce((select sum(d.q) from priced d where d.item_id = i.id), 0) end,
         coalesce((select sum(d.q) from priced d where d.item_id = i.id and d.percent > 0), 0),
         (select min(d.price) from priced d where d.item_id = i.id and d.percent > 0),
         (select max(d.percent) from priced d where d.item_id = i.id and d.percent > 0)
    from menu x
    join items i on i.id = x.item_id and i.organization_id = org
   where i.is_active
   order by x.sort_order, i.category nulls last, i.name;
end;
$$;

-- Row-level security ------------------------------------------------------------------------

alter table public.menu_prices enable row level security;
alter table public.discount_rules enable row level security;
alter table public.sales enable row level security;
alter table public.sale_lines enable row level security;
alter table public.sale_payments enable row level security;

-- Prices and discount rules: members read; owners, admins and outlet managers set them.
do $$
declare t text;
begin
  foreach t in array array['menu_prices', 'discount_rules'] loop
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated using (public.is_member(organization_id))', t);
    execute format(
      'create policy %1$s_write on public.%1$s for all to authenticated
         using (public.has_role(organization_id, array[''owner'', ''admin'', ''outlet_manager'']))
         with check (public.has_role(organization_id, array[''owner'', ''admin'', ''outlet_manager'']))', t);
  end loop;
  -- Sales are written only by record_sale and void_sale.
  foreach t in array array['sales', 'sale_lines', 'sale_payments'] loop
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated using (public.is_member(organization_id))', t);
  end loop;
end $$;

-- Internal helpers stay private; the till calls only these.
revoke all on function public.unit_price(uuid, uuid, uuid, text, date, timestamp) from public;
revoke all on function public.fifo_plan(uuid, uuid, uuid, numeric, date) from public;
do $$
declare f text;
begin
  foreach f in array array[
    'public.pos_menu(uuid)',
    'public.quote_sale(uuid, jsonb)',
    'public.record_sale(uuid, jsonb, jsonb, uuid, text)',
    'public.void_sale(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Reports ------------------------------------------------------------------------------------

-- Per outlet, day, item and size: what sold, at what discount, and the margin. Voided sales excluded.
create view public.daily_item_sales with (security_invoker = true) as
select s.organization_id, s.location_id, s.business_date, l.item_id, l.variant,
       sum(l.qty) as qty_sold,
       sum(l.qty) filter (where l.discount_percent > 0) as qty_discounted,
       sum(round(l.qty * l.list_price_centavos)) as gross_centavos,
       sum(round(l.qty * l.list_price_centavos)) - sum(l.line_total_centavos) as discount_centavos,
       sum(l.line_total_centavos) as net_centavos,
       sum(round(l.qty * l.unit_cost_centavos)) as cost_centavos
  from public.sales s
  join public.sale_lines l on l.sale_id = s.id and l.organization_id = s.organization_id
 where s.status = 'completed'
 group by s.organization_id, s.location_id, s.business_date, l.item_id, l.variant;

grant select on public.daily_item_sales to authenticated;
