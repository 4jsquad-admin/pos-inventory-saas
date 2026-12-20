-- Checks tenant isolation and stock rules. Any failed check raises and stops the run.
\set ON_ERROR_STOP on

insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), -- owner of org A
  ('00000000-0000-0000-0000-0000000000a2'), -- cashier of org A
  ('00000000-0000-0000-0000-0000000000b1'); -- owner of org B

insert into public.organizations(id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Org A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Org B');

insert into public.memberships(organization_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a2', 'cashier'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'owner');

insert into public.businesses(id, organization_id, name, pos_mode) values
  ('aaaaaaaa-0000-0000-0000-0000000000b0', 'aaaaaaaa-0000-0000-0000-000000000000', 'Cafe', 'item'),
  ('bbbbbbbb-0000-0000-0000-0000000000b0', 'bbbbbbbb-0000-0000-0000-000000000000', 'Other cafe', 'item');

insert into public.locations(id, organization_id, business_id, type, name, closing_time) values
  ('aaaaaaaa-0000-0000-0000-0000000000c0', 'aaaaaaaa-0000-0000-0000-000000000000', null, 'commissary', 'Commissary', null),
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000000b0', 'outlet', 'Cafe outlet', '21:00'),
  ('bbbbbbbb-0000-0000-0000-0000000000c1', 'bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-0000000000b0', 'outlet', 'B outlet', '21:00');

insert into public.items(id, organization_id, name, type, category, shelf_life_days) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000000', 'Croissant', 'finished', 'pastry', 1),
  ('bbbbbbbb-0000-0000-0000-0000000000d1', 'bbbbbbbb-0000-0000-0000-000000000000', 'Croissant', 'finished', 'pastry', 1);

-- A row cannot point at another tenant's data, even as superuser.
do $$ begin
  begin
    insert into public.batches(organization_id, item_id, location_id, source, made_date)
    values ('aaaaaaaa-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-0000000000d1',
            'aaaaaaaa-0000-0000-0000-0000000000c1', 'production', '2026-12-20');
    raise exception 'FAIL: cross-tenant item reference was allowed';
  exception when foreign_key_violation then null;
  end;
end $$;

-- Act as the org A cashier.
set role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false); end $$;

do $$ begin
  if (select count(*) from public.items) <> 1 then
    raise exception 'FAIL: cashier sees % items, expected only org A''s 1', (select count(*) from public.items);
  end if;
  if exists (select 1 from public.organizations where name = 'Org B') then
    raise exception 'FAIL: cashier can see Org B';
  end if;
end $$;

-- Cashier cannot change setup data.
do $$ declare n int; begin
  update public.items set name = 'Hacked' where organization_id = 'aaaaaaaa-0000-0000-0000-000000000000';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: cashier updated items'; end if;
end $$;

-- Cashier cannot write into org B.
do $$ begin
  begin
    insert into public.batches(organization_id, item_id, location_id, source, made_date)
    values ('bbbbbbbb-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-0000000000d1',
            'bbbbbbbb-0000-0000-0000-0000000000c1', 'production', '2026-12-20');
    raise exception 'FAIL: cashier inserted into org B';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Stock flows through movements: produce 12, sell 5, then overselling is refused.
insert into public.batches(id, organization_id, item_id, location_id, source, made_date, expiry_date)
values ('aaaaaaaa-0000-0000-0000-0000000000e1', 'aaaaaaaa-0000-0000-0000-000000000000',
        'aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-0000000000c1',
        'production', '2026-12-20', '2026-12-20');

insert into public.stock_movements(organization_id, batch_id, type, qty)
values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'produce', 12),
       ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'sell', -5);

do $$ begin
  if (select qty_remaining from public.batches where id = 'aaaaaaaa-0000-0000-0000-0000000000e1') <> 7 then
    raise exception 'FAIL: expected 7 left after producing 12 and selling 5';
  end if;
  begin
    insert into public.stock_movements(organization_id, batch_id, type, qty)
    values ('aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-0000000000e1', 'sell', -8);
    raise exception 'FAIL: oversell was allowed';
  exception when check_violation then null;
  end;
end $$;

-- Batches cannot be edited directly, and movements cannot be rewritten.
do $$ declare n int; begin
  update public.batches set qty_remaining = 999;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: batch quantity edited directly'; end if;
  delete from public.stock_movements;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: stock movements deleted'; end if;
end $$;

-- Org B owner sees none of org A's stock.
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false); end $$;
do $$ begin
  if exists (select 1 from public.batches) or exists (select 1 from public.stock_movements) then
    raise exception 'FAIL: org B can see org A stock';
  end if;
end $$;

reset role;
select 'All RLS and stock checks passed' as result;
