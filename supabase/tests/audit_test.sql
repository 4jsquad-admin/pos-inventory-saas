-- Audit log: adds, changes and deletes are recorded with who and what changed, nobody can
-- write, change or delete entries directly, and only owners, admins and managers can read it.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000a0d01', 'owner@audit.test'),
  ('00000000-0000-0000-0000-0000000a0d02', 'cashier@audit.test'),
  ('00000000-0000-0000-0000-0000000a0d03', 'outsider@audit.test');
insert into public.organizations(id, name) values
  ('a0d10000-0000-0000-0000-000000000000', 'Audit Co'),
  ('a0d20000-0000-0000-0000-000000000000', 'Other Audit Co');
insert into public.memberships(organization_id, user_id, role) values
  ('a0d10000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000a0d01', 'owner'),
  ('a0d10000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000a0d02', 'cashier'),
  ('a0d20000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000a0d03', 'owner');
insert into public.businesses(id, organization_id, name, pos_mode) values
  ('a0d10000-0000-0000-0000-0000000000b0', 'a0d10000-0000-0000-0000-000000000000', 'Cafe', 'item');
insert into public.locations(id, organization_id, business_id, type, name, closing_time) values
  ('a0d10000-0000-0000-0000-0000000000c1', 'a0d10000-0000-0000-0000-000000000000', 'a0d10000-0000-0000-0000-0000000000b0', 'outlet', 'Cafe', '21:00');

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

set role authenticated;
do $$
declare
  org uuid := 'a0d10000-0000-0000-0000-000000000000';
  cafe uuid := 'a0d10000-0000-0000-0000-0000000000c1';
  owner uuid := '00000000-0000-0000-0000-0000000a0d01';
  item uuid;
  rule uuid;
  e record;
  n integer;
begin
  perform pg_temp.act_as(owner::text);

  -- Add, change and delete are each recorded, by the owner, with a readable label.
  insert into public.items(organization_id, name, type, category, unit) values (org, 'Croissant', 'menu', 'pastry', 'pc') returning id into item;
  insert into public.menu_prices(organization_id, location_id, item_id, variant, price_centavos) values (org, cafe, item, '', 9500);
  update public.menu_prices set price_centavos = 8000 where item_id = item;
  insert into public.discount_rules(organization_id, name, category, trigger_kind, hours, percent)
    values (org, 'Last hour', 'pastry', 'hours_before_close', 1, 30) returning id into rule;
  update public.discount_rules set percent = 40 where id = rule;
  update public.discount_rules set percent = 40 where id = rule; -- no real change: no entry
  delete from public.discount_rules where id = rule;

  select * into e from public.activity_feed(org) where entity = 'menu_price' and action = 'update';
  if e.actor_email is distinct from 'owner@audit.test' or e.label is distinct from 'Croissant at Cafe'
     or e.details -> 'changes' -> 'price_centavos' <> '{"from": 9500, "to": 8000}'::jsonb then
    raise exception 'FAIL: price change not recorded properly: %', row_to_json(e);
  end if;
  select count(*) into n from public.activity_feed(org) where entity = 'discount_rule';
  if n <> 3 then raise exception 'FAIL: expected 3 rule entries (add, change, delete), got %', n; end if;
  select * into e from public.activity_feed(org) where entity = 'discount_rule' and action = 'delete';
  if e.label <> 'Last hour' or (e.details -> 'old' ->> 'percent') <> '40' then
    raise exception 'FAIL: deleted rule not recorded with its old values';
  end if;
  if not exists (select 1 from public.activity_feed(org) where entity = 'item' and action = 'create' and label = 'Croissant') then
    raise exception 'FAIL: new item not recorded';
  end if;

  -- Filters: by user and by kind.
  select count(*) into n from public.activity_feed(org, p_entities => array['item']);
  if n <> 1 then raise exception 'FAIL: kind filter returned %', n; end if;
  select count(*) into n from public.activity_feed(org, p_actor => '00000000-0000-0000-0000-0000000a0d02');
  if n <> 0 then raise exception 'FAIL: user filter returned %', n; end if;

  -- Nobody can write, change or delete entries directly, the owner included.
  begin
    insert into public.activity_log(organization_id, actor_id, action, entity) values (org, owner, 'create', 'item');
    raise exception 'FAIL: client wrote a log entry';
  exception when insufficient_privilege then null;
  end;
  update public.activity_log set action = 'x' where organization_id = org;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: client changed a log entry'; end if;
  delete from public.activity_log where organization_id = org;
  if not exists (select 1 from public.activity_log where organization_id = org) then
    raise exception 'FAIL: client deleted log entries';
  end if;

  -- A cashier, and another company, can't read it.
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000a0d02');
  if exists (select 1 from public.activity_log) then raise exception 'FAIL: cashier can read the log'; end if;
  begin
    perform public.activity_feed(org);
    raise exception 'FAIL: cashier read the feed';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000a0d03');
  begin
    perform public.activity_feed(org);
    raise exception 'FAIL: outsider read the feed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Even the database owner can't rewrite history.
do $$ begin
  update public.activity_log set action = 'x' where organization_id = 'a0d10000-0000-0000-0000-000000000000';
  raise exception 'FAIL: log entry changed';
exception when insufficient_privilege then null;
end $$;

\echo All audit log checks passed
