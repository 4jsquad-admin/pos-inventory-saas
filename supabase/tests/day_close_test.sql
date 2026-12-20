-- End-of-day cash count: expected cash is float plus cash kept (cash taken minus change),
-- a short or over count needs a note, a closed day takes no sales or voids, and only an
-- owner or admin can reopen it.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000dc001', 'owner@close.test'),
  ('00000000-0000-0000-0000-0000000dc002', 'cashier@close.test');
insert into public.organizations(id, name) values ('dc000000-0000-0000-0000-000000000000', 'Close Co');
insert into public.memberships(organization_id, user_id, role) values
  ('dc000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000dc001', 'owner'),
  ('dc000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000dc002', 'cashier');
insert into public.businesses(id, organization_id, name, pos_mode) values
  ('dc000000-0000-0000-0000-0000000000b0', 'dc000000-0000-0000-0000-000000000000', 'Cafe', 'item');
insert into public.locations(id, organization_id, business_id, type, name, closing_time) values
  ('dc000000-0000-0000-0000-0000000000c1', 'dc000000-0000-0000-0000-000000000000', 'dc000000-0000-0000-0000-0000000000b0', 'outlet', 'Cafe', '21:00');
insert into public.items(id, organization_id, name, type, category, unit) values
  ('dc000000-0000-0000-0000-0000000000f1', 'dc000000-0000-0000-0000-000000000000', 'Latte', 'menu', 'coffee', 'cup');
insert into public.menu_prices(organization_id, location_id, item_id, price_centavos) values
  ('dc000000-0000-0000-0000-000000000000', 'dc000000-0000-0000-0000-0000000000c1', 'dc000000-0000-0000-0000-0000000000f1', 15000);

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

set role authenticated;
do $$
declare
  cafe uuid := 'dc000000-0000-0000-0000-0000000000c1';
  latte uuid := 'dc000000-0000-0000-0000-0000000000f1';
  today date := public.location_today('dc000000-0000-0000-0000-0000000000c1');
  two jsonb := jsonb_build_array(jsonb_build_object('item_id', latte, 'qty', 2));
  one jsonb := jsonb_build_array(jsonb_build_object('item_id', latte, 'qty', 1));
  sm jsonb; r jsonb; closing uuid; d record;
begin
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000dc002');
  -- ₱300 paid with ₱500 cash (₱200 change), ₱150 by GCash, and one ₱150 cash sale voided.
  perform public.record_sale(cafe, two, jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 50000)));
  perform public.record_sale(cafe, one, jsonb_build_array(jsonb_build_object('method', 'gcash', 'amount_centavos', 15000)));
  r := public.record_sale(cafe, one, jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 15000)));
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000dc001');
  perform public.void_sale((r ->> 'sale_id')::uuid, 'Wrong order');
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000dc002');

  sm := public.day_summary(cafe, today);
  if (sm ->> 'cash_sales_centavos')::bigint <> 30000 or (sm ->> 'sales_count')::int <> 2
     or (sm ->> 'voids_count')::int <> 1 or (sm -> 'other_payments' ->> 'gcash')::bigint <> 15000 then
    raise exception 'FAIL: day summary wrong: %', sm;
  end if;

  -- Short by ₱20 with no note is refused; with a note it closes.
  begin
    perform public.close_day(cafe, today, 100000, 128000);
    raise exception 'FAIL: short count closed without a note';
  exception when invalid_parameter_value then null;
  end;
  closing := public.close_day(cafe, today, 100000, 128000, '{"1000": 1, "100": 2, "coins": 8000}', 'Gave wrong change');
  select * into d from public.day_closes where id = closing;
  if d.expected_cash_centavos <> 130000 or d.difference_centavos <> -2000 then
    raise exception 'FAIL: close amounts wrong: expected %, difference %', d.expected_cash_centavos, d.difference_centavos;
  end if;

  -- Closed: no more sales, voids or a second close.
  begin
    perform public.record_sale(cafe, one, jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 15000)));
    raise exception 'FAIL: sold on a closed day';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.close_day(cafe, today, 100000, 130000);
    raise exception 'FAIL: closed twice';
  exception when invalid_parameter_value then null;
  end;
  -- The count can't be edited directly.
  update public.day_closes set counted_cash_centavos = 130000 where id = closing;
  if (select counted_cash_centavos from public.day_closes where id = closing) <> 128000 then
    raise exception 'FAIL: count edited';
  end if;

  -- A cashier can't reopen; the owner can, with a reason, and it's logged.
  begin
    perform public.reopen_day(closing, 'Late sale');
    raise exception 'FAIL: cashier reopened';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000dc001');
  perform public.reopen_day(closing, 'Late sale');
  perform public.record_sale(cafe, one, jsonb_build_array(jsonb_build_object('method', 'cash', 'amount_centavos', 15000)));
  if (select count(*) from public.activity_feed('dc000000-0000-0000-0000-000000000000') where entity = 'day_close') <> 2 then
    raise exception 'FAIL: close and reopen not both logged';
  end if;
end $$;
reset role;
\echo All day close checks passed
