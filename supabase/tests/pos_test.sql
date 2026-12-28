-- Outlet POS: pricing matches the domain package, sales take stock first-expiring-first,
-- payments must cover the total, retries don't double-sell, and voids put stock back.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-000000000e01', 'owner@pos.test'),
  ('00000000-0000-0000-0000-000000000e02', 'manager@pos.test'),
  ('00000000-0000-0000-0000-000000000e03', 'cashier@pos.test'),
  ('00000000-0000-0000-0000-000000000e04', 'outsider@pos.test');

insert into public.organizations(id, name) values
  ('eeeeeeee-0000-0000-0000-000000000000', 'POS Co'),
  ('ffffffff-0000-0000-0000-000000000000', 'Other POS Co');
insert into public.memberships(organization_id, user_id, role) values
  ('eeeeeeee-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000e01', 'owner'),
  ('eeeeeeee-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000e02', 'outlet_manager'),
  ('eeeeeeee-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000e03', 'cashier'),
  ('ffffffff-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000e04', 'owner');
insert into public.businesses(id, organization_id, name, pos_mode) values
  ('eeeeeeee-0000-0000-0000-0000000000b0', 'eeeeeeee-0000-0000-0000-000000000000', 'Cafe', 'item');
insert into public.locations(id, organization_id, business_id, type, name, closing_time) values
  ('eeeeeeee-0000-0000-0000-0000000000c0', 'eeeeeeee-0000-0000-0000-000000000000', null, 'commissary', 'Kitchen', null),
  ('eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000b0', 'outlet', 'Cafe', '21:00');
insert into public.items(id, organization_id, name, type, category, unit, shelf_life_days, cost_centavos) values
  ('eeeeeeee-0000-0000-0000-0000000000f1', 'eeeeeeee-0000-0000-0000-000000000000', 'Croissant', 'finished', 'pastry', 'pc', 1, 0),
  ('eeeeeeee-0000-0000-0000-0000000000f2', 'eeeeeeee-0000-0000-0000-000000000000', 'Banana loaf', 'finished', 'cake', 'pc', 3, 0),
  ('eeeeeeee-0000-0000-0000-0000000000f3', 'eeeeeeee-0000-0000-0000-000000000000', 'Latte', 'menu', 'coffee', 'cup', null, 3500),
  ('eeeeeeee-0000-0000-0000-0000000000f4', 'eeeeeeee-0000-0000-0000-000000000000', 'Pesto pasta', 'menu', 'pasta', 'plate', null, 6000);
-- A drink sold in two sizes, and an add-on offered with iced coffee.
insert into public.items(id, organization_id, name, type, category, unit, cost_centavos, tags, is_addon, addon_for) values
  ('eeeeeeee-0000-0000-0000-0000000000f5', 'eeeeeeee-0000-0000-0000-000000000000', 'Iced Spanish Latte', 'menu', 'Caffeinated - Iced', 'cup', 4000,
   '{crowd_favorite,best_with_oatmilk}', false, '{}'),
  ('eeeeeeee-0000-0000-0000-0000000000f6', 'eeeeeeee-0000-0000-0000-000000000000', 'Oatmilk (Oatside)', 'menu', 'Add-ons', 'shot', 1200,
   '{}', true, '{Caffeinated - Iced}');
insert into public.menu_prices(organization_id, location_id, item_id, variant, price_centavos) values
  ('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-0000000000f5', '16oz', 15000),
  ('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-0000000000f5', '20oz', 17000),
  ('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-0000000000f6', '', 3000);
insert into public.menu_prices(organization_id, location_id, item_id, price_centavos, price_floor_centavos) values
  ('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-0000000000f1', 9500, 4000),
  ('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-0000000000f2', 20000, 0),
  ('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1', 'eeeeeeee-0000-0000-0000-0000000000f3', 15000, 0);
insert into public.discount_rules(id, organization_id, name, category, item_id, trigger_kind, hours, days, from_time, percent, is_active) values
  ('eeeeeeee-0000-0000-0000-0000000000d1', 'eeeeeeee-0000-0000-0000-000000000000', 'Two hours to close', 'pastry', null, 'hours_before_close', 2, null, null, 30, true),
  ('eeeeeeee-0000-0000-0000-0000000000d2', 'eeeeeeee-0000-0000-0000-000000000000', 'Last hour', 'pastry', null, 'hours_before_close', 1, null, null, 50, true),
  ('eeeeeeee-0000-0000-0000-0000000000d3', 'eeeeeeee-0000-0000-0000-000000000000', 'Deep', null, 'eeeeeeee-0000-0000-0000-0000000000f1', 'hours_before_close', 1, null, null, 80, false),
  ('eeeeeeee-0000-0000-0000-0000000000d4', 'eeeeeeee-0000-0000-0000-000000000000', 'Day 2 cake', 'cake', null, 'days_before_expiry', null, 0, '14:00', 25, true);

-- Pricing: the same cases as packages/domain/test/discounts.test.ts, at fixed times.
create function pg_temp.price_at(item text, expiry date, at text) returns text language sql as $$
  select p.price || '/' || coalesce(p.percent, 0) || '/' || coalesce(r.name, '-')
    from public.unit_price('eeeeeeee-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-0000000000c1',
                           item::uuid, '', expiry, at::timestamp) p
    left join public.discount_rules r on r.id = p.rule_id;
$$;

do $$
declare
  croissant text := 'eeeeeeee-0000-0000-0000-0000000000f1';
  loaf text := 'eeeeeeee-0000-0000-0000-0000000000f2';
  got text;
  procedure_check record;
begin
  for procedure_check in
    select * from (values
      ('full price before the trigger', croissant, date '2026-12-20', '2026-12-20 18:59', '9500/0/-'),
      ('30% from two hours before closing', croissant, date '2026-12-20', '2026-12-20 19:00', '6650/30/Two hours to close'),
      ('bigger discount in the last hour', croissant, date '2026-12-20', '2026-12-20 20:15', '4750/50/Last hour'),
      ('fresh batch stays full price', croissant, date '2026-12-21', '2026-12-20 20:15', '9500/0/-'),
      ('expired stock gets no discount', croissant, date '2026-12-19', '2026-12-20 20:15', '9500/0/-'),
      ('no expiry, no discount', croissant, null, '2026-12-20 20:15', '9500/0/-'),
      ('day-2 rule waits for its start time', loaf, date '2026-12-20', '2026-12-20 13:00', '20000/0/-'),
      ('day-2 rule from its start time', loaf, date '2026-12-20', '2026-12-20 14:00', '15000/25/Day 2 cake'),
      ('day-2 rule needs the last day', loaf, date '2026-12-21', '2026-12-20 15:00', '20000/0/-')
    ) as t(name, item, expiry, at, expected)
  loop
    got := pg_temp.price_at(procedure_check.item, procedure_check.expiry, procedure_check.at);
    if got <> procedure_check.expected then
      raise exception 'FAIL pricing (%): got %, expected %', procedure_check.name, got, procedure_check.expected;
    end if;
  end loop;

  -- Floor: an 80% item rule would be 1900, but the floor is 4000 (58% off).
  update public.discount_rules set is_active = (id = 'eeeeeeee-0000-0000-0000-0000000000d3')
   where organization_id = 'eeeeeeee-0000-0000-0000-000000000000' and category is distinct from 'cake';
  got := pg_temp.price_at(croissant, '2026-12-20', '2026-12-20 20:30');
  if got <> '4000/58/Deep' then raise exception 'FAIL pricing floor: got %', got; end if;

  -- An outlet-specific rule doesn't leak to other outlets: none here, so check location scoping.
  update public.discount_rules set location_id = 'eeeeeeee-0000-0000-0000-0000000000c0'
   where id = 'eeeeeeee-0000-0000-0000-0000000000d3';
  got := pg_temp.price_at(croissant, '2026-12-20', '2026-12-20 20:30');
  if got <> '9500/0/-' then raise exception 'FAIL: a rule for another location applied: %', got; end if;
end $$;

-- From here on: a deterministic rule (last sellable day, any time), 30% off pastries,
-- with a floor that turns it into 9500 -> 6650.
update public.discount_rules set is_active = false where organization_id = 'eeeeeeee-0000-0000-0000-000000000000';
insert into public.discount_rules(organization_id, name, category, trigger_kind, days, percent) values
  ('eeeeeeee-0000-0000-0000-000000000000', 'Last day pastries', 'pastry', 'days_before_expiry', 0, 30);

set role authenticated;

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

do $$
declare
  cafe uuid := 'eeeeeeee-0000-0000-0000-0000000000c1';
  kitchen uuid := 'eeeeeeee-0000-0000-0000-0000000000c0';
  croissant uuid := 'eeeeeeee-0000-0000-0000-0000000000f1';
  latte uuid := 'eeeeeeee-0000-0000-0000-0000000000f3';
  pasta uuid := 'eeeeeeee-0000-0000-0000-0000000000f4';
  spanish uuid := 'eeeeeeee-0000-0000-0000-0000000000f5';
  oat uuid := 'eeeeeeee-0000-0000-0000-0000000000f6';
  today date := public.location_today('eeeeeeee-0000-0000-0000-0000000000c1');
  old_lot uuid; today_lot uuid; fresh_lot uuid;
  cart jsonb; q jsonb; r jsonb; r2 jsonb; sale1 uuid; ref uuid := gen_random_uuid(); n numeric; c int;
begin
  -- Manager stocks the cafe: 2 already expired, 5 on their last day, 10 good until tomorrow.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000e02');
  old_lot := public.receive_supplier_stock(cafe, croissant, 2, 3000, today - 1, today - 1);
  today_lot := public.receive_supplier_stock(cafe, croissant, 5, 3000, today, today);
  fresh_lot := public.receive_supplier_stock(cafe, croissant, 10, 3200, today, today + 1);

  -- The till's menu shows 15 sellable croissants, 5 of them on a 30% deal, and lattes with no stock count.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000e03');
  if not exists (select 1 from public.pos_menu(cafe) m where m.item_id = croissant and m.qty_available = 15
                   and m.deal_qty = 5 and m.deal_price_centavos = 6650 and m.deal_percent = 30)
     or not exists (select 1 from public.pos_menu(cafe) m where m.item_id = latte and m.qty_available is null and not m.holds_stock) then
    raise exception 'FAIL: till menu is wrong: %', (select jsonb_agg(to_jsonb(m)) from public.pos_menu(cafe) m);
  end if;

  -- Sizes, tags and add-ons on the till's menu.
  if not exists (select 1 from public.pos_menu(cafe) m where m.item_id = spanish and m.list_price_centavos = 15000
                   and m.variants = '[{"variant": "16oz", "price_centavos": 15000}, {"variant": "20oz", "price_centavos": 17000}]'::jsonb
                   and m.tags = '{crowd_favorite,best_with_oatmilk}' and not m.is_addon)
     or not exists (select 1 from public.pos_menu(cafe) m where m.item_id = oat and m.is_addon
                      and m.addon_for = '{Caffeinated - Iced}') then
    raise exception 'FAIL: sizes, tags or add-ons missing from the till menu: %',
      (select jsonb_agg(to_jsonb(m)) from public.pos_menu(cafe) m where m.item_id in (spanish, oat));
  end if;

  -- Each size is priced on its own, the same size merges, and a size with no price is refused.
  q := public.quote_sale(cafe, jsonb_build_array(
         jsonb_build_object('item_id', spanish, 'variant', '16oz', 'qty', 1),
         jsonb_build_object('item_id', spanish, 'variant', '20oz', 'qty', 1),
         jsonb_build_object('item_id', spanish, 'variant', '16oz', 'qty', 1),
         jsonb_build_object('item_id', oat, 'qty', 2)));
  if (q ->> 'total_centavos')::bigint <> 2 * 15000 + 17000 + 2 * 3000 or jsonb_array_length(q -> 'lines') <> 3 then
    raise exception 'FAIL: sized quote is %', q;
  end if;
  begin
    perform public.quote_sale(cafe, jsonb_build_array(jsonb_build_object('item_id', spanish, 'variant', '12oz', 'qty', 1)));
    raise exception 'FAIL: quoted a size with no price';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.quote_sale(cafe, jsonb_build_array(jsonb_build_object('item_id', spanish, 'qty', 1)));
    raise exception 'FAIL: quoted a sized drink without a size';
  exception when invalid_parameter_value then null;
  end;

  -- Cashier quotes 7 croissants and 2 lattes: 5 at 6650, 2 at 9500, 2 x 15000.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000e03');
  cart := jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 4),
                            jsonb_build_object('item_id', latte, 'qty', 2),
                            jsonb_build_object('item_id', croissant, 'qty', 3));
  q := public.quote_sale(cafe, cart);
  if (q ->> 'subtotal_centavos')::bigint <> 7 * 9500 + 30000
     or (q ->> 'total_centavos')::bigint <> 5 * 6650 + 2 * 9500 + 30000
     or (q ->> 'discount_centavos')::bigint <> 5 * 2850 then
    raise exception 'FAIL: quote is %', q;
  end if;
  if (select qty_remaining from public.batches where id = today_lot) <> 5 then
    raise exception 'FAIL: quoting took stock';
  end if;

  -- Payments must cover the total; e-wallets can't be over the total.
  begin
    perform public.record_sale(cafe, cart, jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 50000)));
    raise exception 'FAIL: short payment accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_sale(cafe, cart, jsonb_build_array(jsonb_build_object('method', 'gcash', 'amount_centavos', 200000)));
    raise exception 'FAIL: GCash over the total accepted';
  exception when invalid_parameter_value then null;
  end;
  if (select qty_remaining from public.batches where id = today_lot) <> 5 then
    raise exception 'FAIL: a failed sale left stock taken';
  end if;

  -- Split payment: GCash 50,000 + cash 50,000 on a 82,250 total gives 17,750 change.
  r := public.record_sale(cafe, cart, jsonb_build_array(
         jsonb_build_object('method', 'gcash', 'amount_centavos', 50000, 'reference', 'GC-123'),
         jsonb_build_object('method', 'cash', 'amount_centavos', 50000)), ref);
  sale1 := (r ->> 'sale_id')::uuid;
  if (r ->> 'slip_no')::int <> 1 or (r ->> 'total_centavos')::bigint <> 82250 or (r ->> 'change_centavos')::bigint <> 17750 then
    raise exception 'FAIL: sale result %', r;
  end if;
  if (select qty_remaining from public.batches where id = today_lot) <> 0
     or (select qty_remaining from public.batches where id = fresh_lot) <> 8
     or (select qty_remaining from public.batches where id = old_lot) <> 2 then
    raise exception 'FAIL: sale did not take the last-day croissants first, or sold expired ones';
  end if;
  select count(*) into c from public.sale_lines where sale_id = sale1;
  if c <> 3 then raise exception 'FAIL: expected 3 sale lines (2 batches + latte), got %', c; end if;
  if (select sum(qty * unit_cost_centavos) from public.sale_lines where sale_id = sale1) <> 5 * 3000 + 2 * 3200 + 2 * 3500 then
    raise exception 'FAIL: cost of goods sold is wrong';
  end if;

  -- A retried checkout with the same reference returns the first sale and sells nothing more.
  r2 := public.record_sale(cafe, cart, jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 100000)), ref);
  if (r2 ->> 'sale_id')::uuid <> sale1 or not (r2 ->> 'duplicate')::boolean then
    raise exception 'FAIL: retry made a new sale: %', r2;
  end if;
  if (select qty_remaining from public.batches where id = fresh_lot) <> 8 then
    raise exception 'FAIL: retry took stock again';
  end if;

  -- More than is in stock, an item with no price here, and an empty cart are refused.
  begin
    perform public.record_sale(cafe, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 9)),
                               jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 1000000)));
    raise exception 'FAIL: sold more croissants than in stock';
  exception when check_violation then null;
  end;
  begin
    perform public.record_sale(cafe, jsonb_build_array(jsonb_build_object('item_id', pasta, 'qty', 1)),
                               jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 100000)));
    raise exception 'FAIL: sold an item with no price';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.quote_sale(cafe, '[]'::jsonb);
    raise exception 'FAIL: quoted an empty cart';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_sale(kitchen, jsonb_build_array(jsonb_build_object('item_id', latte, 'qty', 1)),
                               jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 15000)));
    raise exception 'FAIL: recorded a sale at the commissary';
  exception when invalid_parameter_value then null;
  end;

  -- Second sale gets the next slip number; sizes are kept on the sale lines and the report.
  r := public.record_sale(cafe, jsonb_build_array(jsonb_build_object('item_id', latte, 'qty', 1),
                                                  jsonb_build_object('item_id', spanish, 'variant', '20oz', 'qty', 1),
                                                  jsonb_build_object('item_id', oat, 'qty', 1)),
                          jsonb_build_array(jsonb_build_object('method', 'card', 'amount_centavos', 35000)));
  if (r ->> 'slip_no')::int <> 2 or (r ->> 'change_centavos')::bigint <> 0 then
    raise exception 'FAIL: second sale %', r;
  end if;
  if not exists (select 1 from public.sale_lines where sale_id = (r ->> 'sale_id')::uuid and item_id = spanish
                   and variant = '20oz' and unit_price_centavos = 17000)
     or not exists (select 1 from public.daily_item_sales where location_id = cafe and item_id = spanish
                      and variant = '20oz' and qty_sold = 1) then
    raise exception 'FAIL: size not recorded on the sale or report';
  end if;

  -- Cashiers can't write sales or prices directly, or void.
  begin
    insert into public.sales(organization_id, location_id, slip_no, business_date, subtotal_centavos, discount_centavos,
                             total_centavos, paid_centavos)
      values ('eeeeeeee-0000-0000-0000-000000000000', cafe, 99, today, 0, 0, 0, 0);
    raise exception 'FAIL: cashier inserted a sale directly';
  exception when insufficient_privilege then null;
  end;
  update public.menu_prices set price_centavos = 1 where item_id = croissant;
  get diagnostics c = row_count;
  if c <> 0 then raise exception 'FAIL: cashier changed a price'; end if;
  begin
    perform public.void_sale(sale1, 'Customer changed mind');
    raise exception 'FAIL: cashier voided a sale';
  exception when insufficient_privilege then null;
  end;

  -- Daily report before the void: 7 croissants, 5 of them discounted.
  select qty_sold into n from public.daily_item_sales where location_id = cafe and business_date = today and item_id = croissant;
  if n <> 7 then raise exception 'FAIL: report shows % croissants sold', n; end if;
  if (select discount_centavos from public.daily_item_sales where location_id = cafe and business_date = today and item_id = croissant) <> 14250 then
    raise exception 'FAIL: report discount is wrong';
  end if;

  -- Manager voids sale 1: the croissants go back to the batches they came from.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000e02');
  begin
    perform public.void_sale(sale1, '  ');
    raise exception 'FAIL: voided without a reason';
  exception when invalid_parameter_value then null;
  end;
  perform public.void_sale(sale1, 'Customer changed mind');
  if (select qty_remaining from public.batches where id = today_lot) <> 5
     or (select qty_remaining from public.batches where id = fresh_lot) <> 10 then
    raise exception 'FAIL: void did not return stock';
  end if;
  if exists (select 1 from public.daily_item_sales where location_id = cafe and business_date = today and item_id = croissant) then
    raise exception 'FAIL: voided sale still in the report';
  end if;
  begin
    perform public.void_sale(sale1, 'Again');
    raise exception 'FAIL: voided twice';
  exception when invalid_parameter_value then null;
  end;

  -- Another company can't see or sell at this outlet.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000e04');
  begin
    perform public.quote_sale(cafe, cart);
    raise exception 'FAIL: outsider quoted at another company''s outlet';
  exception when invalid_parameter_value then null;
  end;
  if exists (select 1 from public.sales) or exists (select 1 from public.menu_prices) then
    raise exception 'FAIL: outsider can read sales or prices';
  end if;
end $$;

reset role;
\echo All POS checks passed
