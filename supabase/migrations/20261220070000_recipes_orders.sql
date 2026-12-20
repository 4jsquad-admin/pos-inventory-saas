-- Recipes, next-day orders from outlets, and resolving short deliveries.
--
-- Recipes: what goes into a batch of a finished item and how many it yields, so production
-- can be filled in for you and each item has a known ingredient cost.
-- Orders: each outlet orders what it needs for a delivery date; the commissary sees the
-- totals against its stock and dispatches straight from an order.
-- Short deliveries: when an outlet confirms fewer than were sent, the commissary decides
-- whether the missing stock was never loaded (back into its stock) or lost (written off).

-- Recipes -------------------------------------------------------------------------------------

create table public.recipes (
  organization_id uuid not null,
  item_id uuid not null,
  yield_qty numeric(12,3) not null check (yield_qty > 0),
  note text,
  updated_at timestamptz not null default now(),
  primary key (organization_id, item_id),
  foreign key (organization_id, item_id) references public.items(organization_id, id) on delete cascade
);

create table public.recipe_lines (
  organization_id uuid not null,
  item_id uuid not null,
  ingredient_id uuid not null,
  qty numeric(12,3) not null check (qty > 0),
  primary key (organization_id, item_id, ingredient_id),
  foreign key (organization_id, item_id) references public.recipes(organization_id, item_id) on delete cascade,
  foreign key (organization_id, ingredient_id) references public.items(organization_id, id),
  check (item_id <> ingredient_id)
);

alter table public.recipes enable row level security;
alter table public.recipe_lines enable row level security;
create policy recipes_select on public.recipes for select to authenticated using (public.is_member(organization_id));
create policy recipe_lines_select on public.recipe_lines for select to authenticated using (public.is_member(organization_id));
-- Written only by save_recipe / delete_recipe, which log each change.

-- p_lines: [{"ingredient_id": "...", "qty": 1.5}, ...]. Replaces the whole recipe.
create function public.save_recipe(p_item uuid, p_yield numeric, p_lines jsonb, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  org uuid;
  existed boolean;
  l jsonb;
begin
  select organization_id into org from items where id = p_item;
  if org is null or not public.is_member(org) then
    raise exception 'Item not found' using errcode = '22023';
  end if;
  perform public.assert_role(org, array['owner', 'admin', 'commissary_manager']);
  if p_yield is null or p_yield <= 0 then
    raise exception 'The recipe must make more than zero' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one ingredient' using errcode = '22023';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l ->> 'ingredient_id')::uuid = p_item then
      raise exception 'An item can''t be an ingredient of itself' using errcode = '22023';
    end if;
    if coalesce((l ->> 'qty')::numeric, 0) <= 0 then
      raise exception 'Ingredient amounts must be more than zero' using errcode = '22023';
    end if;
    if not exists (select 1 from items where id = (l ->> 'ingredient_id')::uuid and organization_id = org) then
      raise exception 'Ingredient not found' using errcode = '22023';
    end if;
  end loop;

  existed := exists (select 1 from recipes where organization_id = org and item_id = p_item);
  insert into recipes(organization_id, item_id, yield_qty, note, updated_at)
    values (org, p_item, p_yield, nullif(trim(p_note), ''), now())
    on conflict (organization_id, item_id) do update set yield_qty = excluded.yield_qty, note = excluded.note, updated_at = now();
  delete from recipe_lines where organization_id = org and item_id = p_item;
  insert into recipe_lines(organization_id, item_id, ingredient_id, qty)
    select org, p_item, (x ->> 'ingredient_id')::uuid, sum((x ->> 'qty')::numeric)
      from jsonb_array_elements(p_lines) x group by 3;

  insert into activity_log(organization_id, actor_id, action, entity, entity_id, label, details)
    select org, auth.uid(), case when existed then 'update' else 'create' end, 'recipe', p_item, i.name,
           jsonb_build_object('yield', p_yield, 'ingredients',
             (select jsonb_agg(jsonb_build_object('name', g.name, 'qty', rl.qty, 'unit', g.unit) order by g.name)
                from recipe_lines rl join items g on g.id = rl.ingredient_id
               where rl.organization_id = org and rl.item_id = p_item))
      from items i where i.id = p_item;
end $$;

create function public.delete_recipe(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  org uuid;
begin
  select organization_id into org from recipes where item_id = p_item;
  if org is null or not public.is_member(org) then
    raise exception 'Recipe not found' using errcode = '22023';
  end if;
  perform public.assert_role(org, array['owner', 'admin', 'commissary_manager']);
  delete from recipes where organization_id = org and item_id = p_item;
  insert into activity_log(organization_id, actor_id, action, entity, entity_id, label)
    select org, auth.uid(), 'delete', 'recipe', p_item, name from items where id = p_item;
end $$;

-- Next-day orders -------------------------------------------------------------------------

create table public.outlet_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  delivery_date date not null,
  status text not null default 'open' check (status in ('open', 'dispatched')),
  note text,
  transfer_id uuid,
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, location_id, delivery_date),
  foreign key (organization_id, location_id) references public.locations(organization_id, id),
  foreign key (organization_id, transfer_id) references public.transfers(organization_id, id)
);

create table public.outlet_order_lines (
  organization_id uuid not null,
  order_id uuid not null,
  item_id uuid not null,
  qty numeric(12,3) not null check (qty > 0),
  primary key (organization_id, order_id, item_id),
  foreign key (organization_id, order_id) references public.outlet_orders(organization_id, id) on delete cascade,
  foreign key (organization_id, item_id) references public.items(organization_id, id)
);

alter table public.outlet_orders enable row level security;
alter table public.outlet_order_lines enable row level security;
create policy outlet_orders_select on public.outlet_orders for select to authenticated using (public.is_member(organization_id));
create policy outlet_order_lines_select on public.outlet_order_lines for select to authenticated using (public.is_member(organization_id));
-- Written only by save_order / dispatch_order.

-- p_lines: [{"item_id": "...", "qty": 24}, ...]. Replaces the outlet's order for that date;
-- an empty list withdraws it. Only open orders for today or later can change.
create function public.save_order(p_location uuid, p_delivery_date date, p_lines jsonb, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  o outlet_orders%rowtype;
  l jsonb;
  n integer;
  had_order boolean;
begin
  perform public.assert_role(org, array['owner', 'admin', 'outlet_manager']);
  if (select type from locations where id = p_location) <> 'outlet' then
    raise exception 'Orders are placed by outlets' using errcode = '22023';
  end if;
  if p_delivery_date is null or p_delivery_date < public.location_today(p_location) then
    raise exception 'Pick today or a later delivery date' using errcode = '22023';
  end if;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    if coalesce((l ->> 'qty')::numeric, 0) < 0 then
      raise exception 'Quantities can''t be negative' using errcode = '22023';
    end if;
  end loop;

  select * into o from outlet_orders where organization_id = org and location_id = p_location and delivery_date = p_delivery_date for update;
  had_order := found;
  if had_order and o.status <> 'open' then
    raise exception 'This order was already dispatched, so it can''t be changed' using errcode = '22023';
  end if;
  select count(*) into n from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x where (x ->> 'qty')::numeric > 0;
  if n = 0 then
    if had_order then
      delete from outlet_orders where id = o.id;
      insert into activity_log(organization_id, actor_id, action, entity, entity_id, label)
        select org, auth.uid(), 'delete', 'order', o.id, l2.name || ' for ' || to_char(p_delivery_date, 'Mon DD') from locations l2 where l2.id = p_location;
    end if;
    return null;
  end if;

  if not had_order then
    insert into outlet_orders(organization_id, location_id, delivery_date, note)
      values (org, p_location, p_delivery_date, nullif(trim(p_note), '')) returning * into o;
  else
    update outlet_orders set note = nullif(trim(p_note), ''), updated_at = now(), updated_by = auth.uid() where id = o.id;
  end if;
  delete from outlet_order_lines where organization_id = org and order_id = o.id;
  insert into outlet_order_lines(organization_id, order_id, item_id, qty)
    select org, o.id, (x ->> 'item_id')::uuid, sum((x ->> 'qty')::numeric)
      from jsonb_array_elements(p_lines) x where (x ->> 'qty')::numeric > 0 group by 3;

  insert into activity_log(organization_id, actor_id, action, entity, entity_id, label, details)
    select org, auth.uid(), 'save', 'order', o.id, l2.name || ' for ' || to_char(p_delivery_date, 'Mon DD'),
           jsonb_build_object('lines', (select jsonb_agg(jsonb_build_object('name', i.name, 'qty', ol.qty, 'unit', i.unit) order by i.name)
                                          from outlet_order_lines ol join items i on i.id = ol.item_id where ol.order_id = o.id))
      from locations l2 where l2.id = p_location;
  return o.id;
end $$;

-- Sends an order from the commissary. p_lines can send less than ordered (e.g. not enough
-- stock); left out, it sends exactly what was ordered.
create function public.dispatch_order(p_order uuid, p_from uuid, p_lines jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o outlet_orders%rowtype;
  t_id uuid;
  lines jsonb;
begin
  select * into o from outlet_orders where id = p_order for update;
  if not found or not public.is_member(o.organization_id) then
    raise exception 'Order not found' using errcode = '22023';
  end if;
  if o.status <> 'open' then
    raise exception 'This order was already dispatched' using errcode = '22023';
  end if;
  if (select type from locations where id = p_from and organization_id = o.organization_id) is distinct from 'commissary' then
    raise exception 'Orders are sent from the commissary' using errcode = '22023';
  end if;
  lines := coalesce(p_lines, (select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty))
                                from outlet_order_lines where order_id = o.id));
  select coalesce(jsonb_agg(x), '[]'::jsonb) into lines from jsonb_array_elements(lines) x where (x ->> 'qty')::numeric > 0;
  -- dispatch_transfer checks the role and the stock, and logs the dispatch.
  t_id := public.dispatch_transfer(p_from, o.location_id, o.delivery_date, lines, coalesce(o.note, 'Next-day order'));
  update outlet_orders set status = 'dispatched', transfer_id = t_id, updated_at = now(), updated_by = auth.uid() where id = o.id;
  return t_id;
end $$;

-- Short deliveries ----------------------------------------------------------------------------

alter table public.transfers
  add column resolution text check (resolution in ('returned', 'written_off')),
  add column resolution_note text,
  add column resolved_at timestamptz,
  add column resolved_by uuid;

-- 'returned': the missing stock never left, so it goes back into the commissary lots it came
-- from. 'written_off': it was lost or damaged on the way; it stays out of stock, and its cost
-- is recorded.
create function public.resolve_short_delivery(p_transfer uuid, p_resolution text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  t transfers%rowtype;
  l record;
  lost bigint := 0;
begin
  select * into t from transfers where id = p_transfer for update;
  if not found or not public.is_member(t.organization_id) then
    raise exception 'Delivery not found' using errcode = '22023';
  end if;
  perform public.assert_role(t.organization_id, array['owner', 'admin', 'commissary_manager']);
  if t.status <> 'disputed' then
    raise exception 'Only short deliveries need resolving' using errcode = '22023';
  end if;
  if p_resolution not in ('returned', 'written_off') then
    raise exception 'Choose what happened to the missing stock' using errcode = '22023';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Add a note on what happened' using errcode = '22023';
  end if;

  for l in select * from transfer_lines where transfer_id = t.id and qty_received < qty_sent loop
    lost := lost + round((l.qty_sent - l.qty_received) * l.unit_cost_centavos);
    if p_resolution = 'returned' and l.from_batch_id is not null then
      insert into stock_movements(organization_id, batch_id, type, qty, reason, ref_table, ref_id)
        values (t.organization_id, l.from_batch_id, 'adjust', l.qty_sent - l.qty_received,
                'Short delivery: not loaded, back in stock', 'transfers', t.id);
    end if;
  end loop;

  update transfers
     set status = 'received', resolution = p_resolution, resolution_note = trim(p_note),
         resolved_at = now(), resolved_by = auth.uid()
   where id = t.id;
  insert into activity_log(organization_id, actor_id, action, entity, entity_id, details)
    values (t.organization_id, auth.uid(), 'resolve', 'transfer', t.id,
            jsonb_build_object('resolution', p_resolution, 'note', trim(p_note),
                               'written_off_centavos', case when p_resolution = 'written_off' then lost else 0 end));
end $$;

revoke all on function public.save_recipe(uuid, numeric, jsonb, text) from public;
revoke all on function public.delete_recipe(uuid) from public;
revoke all on function public.save_order(uuid, date, jsonb, text) from public;
revoke all on function public.dispatch_order(uuid, uuid, jsonb) from public;
revoke all on function public.resolve_short_delivery(uuid, text, text) from public;
grant execute on function public.save_recipe(uuid, numeric, jsonb, text) to authenticated;
grant execute on function public.delete_recipe(uuid) to authenticated;
grant execute on function public.save_order(uuid, date, jsonb, text) to authenticated;
grant execute on function public.dispatch_order(uuid, uuid, jsonb) to authenticated;
grant execute on function public.resolve_short_delivery(uuid, text, text) to authenticated;
