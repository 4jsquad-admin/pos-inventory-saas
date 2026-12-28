-- Recipes, next-day orders and short deliveries.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-00000000f001', 'owner@orders.test'),
  ('00000000-0000-0000-0000-00000000f002', 'outlet@orders.test'),
  ('00000000-0000-0000-0000-00000000f003', 'kitchen@orders.test');
insert into public.organizations(id, name) values ('0f000000-0000-0000-0000-000000000000', 'Orders Co');
insert into public.memberships(organization_id, user_id, role) values
  ('0f000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000f001', 'owner'),
  ('0f000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000f002', 'outlet_manager'),
  ('0f000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000f003', 'commissary_manager');
insert into public.businesses(id, organization_id, name, pos_mode) values
  ('0f000000-0000-0000-0000-0000000000b0', '0f000000-0000-0000-0000-000000000000', 'Cafe', 'item');
insert into public.locations(id, organization_id, business_id, type, name) values
  ('0f000000-0000-0000-0000-0000000000c0', '0f000000-0000-0000-0000-000000000000', null, 'commissary', 'Kitchen'),
  ('0f000000-0000-0000-0000-0000000000c1', '0f000000-0000-0000-0000-000000000000', '0f000000-0000-0000-0000-0000000000b0', 'outlet', 'Cafe');
insert into public.items(id, organization_id, name, type, unit, shelf_life_days) values
  ('0f000000-0000-0000-0000-0000000000f1', '0f000000-0000-0000-0000-000000000000', 'Flour', 'raw', 'kg', null),
  ('0f000000-0000-0000-0000-0000000000f2', '0f000000-0000-0000-0000-000000000000', 'Croissant', 'finished', 'pc', 2);

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

set role authenticated;
do $$
declare
  kitchen uuid := '0f000000-0000-0000-0000-0000000000c0';
  cafe uuid := '0f000000-0000-0000-0000-0000000000c1';
  flour uuid := '0f000000-0000-0000-0000-0000000000f1';
  croissant uuid := '0f000000-0000-0000-0000-0000000000f2';
  tomorrow date := public.location_today('0f000000-0000-0000-0000-0000000000c1') + 1;
  ord uuid; t uuid; line uuid; n numeric;
begin
  -- Recipes: kitchen staff save them; outlet staff can't.
  perform pg_temp.act_as('00000000-0000-0000-0000-00000000f002');
  begin
    perform public.save_recipe(croissant, 12, jsonb_build_array(jsonb_build_object('ingredient_id', flour, 'qty', 1.2)));
    raise exception 'FAIL: outlet manager saved a recipe';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.act_as('00000000-0000-0000-0000-00000000f003');
  begin
    perform public.save_recipe(croissant, 12, jsonb_build_array(jsonb_build_object('ingredient_id', croissant, 'qty', 1)));
    raise exception 'FAIL: item saved as its own ingredient';
  exception when invalid_parameter_value then null;
  end;
  perform public.save_recipe(croissant, 12, jsonb_build_array(jsonb_build_object('ingredient_id', flour, 'qty', 1.2)), 'Butter later');
  perform public.save_recipe(croissant, 12, jsonb_build_array(jsonb_build_object('ingredient_id', flour, 'qty', 1.5)));
  if (select qty from public.recipe_lines where item_id = croissant) <> 1.5 then raise exception 'FAIL: recipe not replaced'; end if;
  if (select count(*) from public.activity_log where entity = 'recipe' and entity_id = croissant) <> 2 then
    raise exception 'FAIL: recipe changes not logged';
  end if;

  -- Stock for the order: 10 kg flour in, 24 croissants made.
  perform public.receive_supplier_stock(kitchen, flour, 10, 5000);
  perform public.record_production(kitchen, croissant, 24, jsonb_build_array(jsonb_build_object('item_id', flour, 'qty', 3)));

  -- The outlet orders for tomorrow and changes its mind; the kitchen can't place orders.
  begin
    perform public.save_order(cafe, tomorrow, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 20)));
    raise exception 'FAIL: kitchen placed an outlet order';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.act_as('00000000-0000-0000-0000-00000000f002');
  begin
    perform public.save_order(cafe, tomorrow - 2, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 20)));
    raise exception 'FAIL: ordered for a past date';
  exception when invalid_parameter_value then null;
  end;
  ord := public.save_order(cafe, tomorrow, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 20)));
  if public.save_order(cafe, tomorrow, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 18)), 'Rainy day') <> ord then
    raise exception 'FAIL: second save made a new order';
  end if;
  if (select qty from public.outlet_order_lines where order_id = ord) <> 18 then raise exception 'FAIL: order not updated'; end if;
  -- The outlet can't dispatch its own order.
  begin
    perform public.dispatch_order(ord, kitchen);
    raise exception 'FAIL: outlet dispatched';
  exception when insufficient_privilege then null;
  end;

  -- The kitchen dispatches it; then it's locked.
  perform pg_temp.act_as('00000000-0000-0000-0000-00000000f003');
  t := public.dispatch_order(ord, kitchen);
  if (select status from public.outlet_orders where id = ord) <> 'dispatched' or (select sum(qty_sent) from public.transfer_lines where transfer_id = t) <> 18 then
    raise exception 'FAIL: order not dispatched as ordered';
  end if;
  perform pg_temp.act_as('00000000-0000-0000-0000-00000000f002');
  begin
    perform public.save_order(cafe, tomorrow, jsonb_build_array(jsonb_build_object('item_id', croissant, 'qty', 30)));
    raise exception 'FAIL: changed a dispatched order';
  exception when invalid_parameter_value then null;
  end;

  -- 15 of 18 arrive. The kitchen finds 3 were never loaded: they go back into its stock.
  select id into line from public.transfer_lines where transfer_id = t limit 1;
  if public.receive_transfer(t, jsonb_build_array(jsonb_build_object('line_id', line, 'qty_received', 15))) <> 'disputed' then
    raise exception 'FAIL: short delivery not flagged';
  end if;
  begin
    perform public.resolve_short_delivery(t, 'returned', 'Found in the chiller');
    raise exception 'FAIL: outlet resolved a short delivery';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.act_as('00000000-0000-0000-0000-00000000f003');
  begin
    perform public.resolve_short_delivery(t, 'returned', '');
    raise exception 'FAIL: resolved without a note';
  exception when invalid_parameter_value then null;
  end;
  perform public.resolve_short_delivery(t, 'returned', 'Found in the chiller');
  select qty into n from public.stock_on_hand where location_id = kitchen and item_id = croissant;
  if n <> 9 then raise exception 'FAIL: kitchen should have 9 croissants back, has %', n; end if;
  if (select status from public.transfers where id = t) <> 'received' then raise exception 'FAIL: not marked resolved'; end if;
  begin
    perform public.resolve_short_delivery(t, 'written_off', 'Again');
    raise exception 'FAIL: resolved twice';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
\echo All recipe and order checks passed
