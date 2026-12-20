-- Stock engine: receiving, production, dispatch, receiving at the outlet, sales and waste.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-000000000c01', 'owner@stock.test'),
  ('00000000-0000-0000-0000-000000000c02', 'kitchen@stock.test'),
  ('00000000-0000-0000-0000-000000000c03', 'cafe-manager@stock.test'),
  ('00000000-0000-0000-0000-000000000c04', 'cashier@stock.test'),
  ('00000000-0000-0000-0000-000000000c05', 'outsider@other.test');

insert into public.organizations(id, name) values
  ('cccccccc-0000-0000-0000-000000000000', 'Stock Co'),
  ('dddddddd-0000-0000-0000-000000000000', 'Other Co');
insert into public.memberships(organization_id, user_id, role) values
  ('cccccccc-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000c01', 'owner'),
  ('cccccccc-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000c02', 'commissary_manager'),
  ('cccccccc-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000c03', 'outlet_manager'),
  ('cccccccc-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000c04', 'cashier'),
  ('dddddddd-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000c05', 'owner');
insert into public.businesses(id, organization_id, name, pos_mode) values
  ('cccccccc-0000-0000-0000-0000000000b0', 'cccccccc-0000-0000-0000-000000000000', 'Cafe', 'item');
insert into public.locations(id, organization_id, business_id, type, name) values
  ('cccccccc-0000-0000-0000-0000000000c0', 'cccccccc-0000-0000-0000-000000000000', null, 'commissary', 'Kitchen'),
  ('cccccccc-0000-0000-0000-0000000000c1', 'cccccccc-0000-0000-0000-000000000000', 'cccccccc-0000-0000-0000-0000000000b0', 'outlet', 'Cafe');
insert into public.items(id, organization_id, name, type, category, unit, shelf_life_days) values
  ('cccccccc-0000-0000-0000-0000000000f1', 'cccccccc-0000-0000-0000-000000000000', 'Flour', 'raw', 'dry', 'kg', null),
  ('cccccccc-0000-0000-0000-0000000000f2', 'cccccccc-0000-0000-0000-000000000000', 'Croissant', 'finished', 'pastry', 'pc', 1);

set role authenticated;

-- Helper to act as a user.
create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

do $$
declare
  kitchen uuid := 'cccccccc-0000-0000-0000-0000000000c0';
  cafe uuid := 'cccccccc-0000-0000-0000-0000000000c1';
  flour uuid := 'cccccccc-0000-0000-0000-0000000000f1';
  croissant uuid := 'cccccccc-0000-0000-0000-0000000000f2';
  today date := public.location_today('cccccccc-0000-0000-0000-0000000000c0');
  late_lot uuid; early_lot uuid; batch uuid; t uuid; line uuid; status text; n numeric;
begin
  -- Supplier receiving: two lots of flour; production must use the one expiring first.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c02');
  late_lot := public.receive_supplier_stock(kitchen, flour, 10, 5000, today, today + 30);
  early_lot := public.receive_supplier_stock(kitchen, flour, 3, 4000, today, today + 10);

  -- Produce 20 croissants from 2 kg of flour: cost 2 x 4000 / 20 = 400 each, sell today only.
  batch := public.record_production(kitchen, croissant, 20, jsonb_build_array(jsonb_build_object('item_id', flour, 'qty', 2)));
  if (select qty_remaining from public.batches where id = early_lot) <> 1 then
    raise exception 'FAIL: production did not take flour from the lot expiring first';
  end if;
  if (select unit_cost_centavos from public.batches where id = batch) <> 400 then
    raise exception 'FAIL: croissant cost is %, expected 400', (select unit_cost_centavos from public.batches where id = batch);
  end if;
  if (select expiry_date from public.batches where id = batch) <> today then
    raise exception 'FAIL: same-day croissant should expire today';
  end if;

  -- A cashier cannot dispatch from the commissary.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c04');
  begin
    perform public.dispatch_transfer(kitchen, cafe, today, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 5)));
    raise exception 'FAIL: cashier dispatched stock';
  exception when insufficient_privilege then null;
  end;

  -- Kitchen dispatches 15 croissants; 5 stay at the commissary.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c02');
  t := public.dispatch_transfer(kitchen, cafe, today, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 15)));
  select qty into n from public.stock_on_hand where location_id = kitchen and item_id = croissant;
  if n <> 5 then raise exception 'FAIL: commissary should have 5 croissants left, has %', n; end if;
  begin
    perform public.dispatch_transfer(kitchen, cafe, today, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 6)));
    raise exception 'FAIL: dispatched more than the commissary had';
  exception when check_violation then null;
  end;

  -- Cafe receives 13 of 15: the delivery is flagged as disputed.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c03');
  select id into line from public.transfer_lines where transfer_id = t;
  status := public.receive_transfer(t, jsonb_build_array(jsonb_build_object('line_id', line, 'qty_received', 13)));
  if status <> 'disputed' then raise exception 'FAIL: short delivery not flagged, got %', status; end if;
  select qty into n from public.stock_on_hand where location_id = cafe and item_id = croissant;
  if n <> 13 then raise exception 'FAIL: cafe should have 13 croissants, has %', n; end if;
  if (select expiry_date from public.batches where location_id = cafe and item_id = croissant) <> today then
    raise exception 'FAIL: expiry date did not travel with the batch';
  end if;
  begin
    perform public.receive_transfer(t);
    raise exception 'FAIL: delivery received twice';
  exception when sqlstate '22023' then null;
  end;

  -- Cashier sells 10, then cannot oversell or record waste.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c04');
  perform public.record_stock_out(cafe, croissant, 10, 'sell');
  begin
    perform public.record_stock_out(cafe, croissant, 5, 'sell');
    raise exception 'FAIL: oversold';
  exception when check_violation then null;
  end;
  begin
    perform public.record_stock_out(cafe, croissant, 1, 'waste', 'dropped');
    raise exception 'FAIL: cashier recorded waste';
  exception when insufficient_privilege then null;
  end;

  -- Manager records waste; a reason is required.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c03');
  begin
    perform public.record_stock_out(cafe, croissant, 3, 'waste');
    raise exception 'FAIL: waste without a reason';
  exception when sqlstate '22023' then null;
  end;
  perform public.record_stock_out(cafe, croissant, 3, 'waste', 'unsold at close');
  if exists (select 1 from public.stock_on_hand where location_id = cafe and item_id = croissant) then
    raise exception 'FAIL: cafe should have no croissants left';
  end if;

  -- Clients cannot create transfers directly.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c01');
  begin
    insert into public.transfers(organization_id, from_location_id, to_location_id, delivery_date)
      values ('cccccccc-0000-0000-0000-000000000000', kitchen, cafe, today);
    raise exception 'FAIL: transfer inserted directly';
  exception when insufficient_privilege then null;
  end;

  -- Another company cannot touch this stock.
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c05');
  begin
    perform public.receive_supplier_stock(kitchen, flour, 1, 1);
    raise exception 'FAIL: outsider received stock into another company';
  exception when sqlstate '22023' then null;
  end;
  if exists (select 1 from public.stock_on_hand) then
    raise exception 'FAIL: outsider can see stock';
  end if;
end $$;

-- Expired stock: not sellable, shown as expired, and can be written off by batch.
reset role;
insert into public.batches(id, organization_id, item_id, location_id, source, made_date, expiry_date)
values ('cccccccc-0000-0000-0000-0000000000e9', 'cccccccc-0000-0000-0000-000000000000',
        'cccccccc-0000-0000-0000-0000000000f2', 'cccccccc-0000-0000-0000-0000000000c1', 'production',
        public.location_today('cccccccc-0000-0000-0000-0000000000c1') - 2,
        public.location_today('cccccccc-0000-0000-0000-0000000000c1') - 2);
insert into public.stock_movements(organization_id, batch_id, type, qty)
values ('cccccccc-0000-0000-0000-000000000000', 'cccccccc-0000-0000-0000-0000000000e9', 'produce', 4);
set role authenticated;

do $$ begin
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c04');
  begin
    perform public.record_stock_out('cccccccc-0000-0000-0000-0000000000c1', 'cccccccc-0000-0000-0000-0000000000f2', 1, 'sell');
    raise exception 'FAIL: sold an expired croissant';
  exception when check_violation then null;
  end;
  if (select status from public.batch_expiry_status where batch_id = 'cccccccc-0000-0000-0000-0000000000e9') <> 'expired' then
    raise exception 'FAIL: expired batch not flagged';
  end if;
  perform pg_temp.act_as('00000000-0000-0000-0000-000000000c03');
  perform public.record_batch_waste('cccccccc-0000-0000-0000-0000000000e9', 4, 'expired');
  if exists (select 1 from public.batch_expiry_status where batch_id = 'cccccccc-0000-0000-0000-0000000000e9') then
    raise exception 'FAIL: expired batch still has stock';
  end if;
end $$;

reset role;
select 'All stock engine checks passed' as result;
