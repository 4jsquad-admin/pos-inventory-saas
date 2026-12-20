-- Audit log: every add, change, delete, sale and stock action is recorded with the time, the
-- user and what changed (old and new values). Recording happens in the database through
-- triggers, so no screen or script can skip it, and nobody (owners included) can edit or
-- delete an entry. Owners, admins and managers read it through activity_feed().

-- A short human name for what was touched, e.g. "Croissant 16oz at CC Bakery & Café".
alter table public.activity_log add column label text;
create index activity_log_actor_idx on public.activity_log(organization_id, actor_id, created_at desc);

-- Locked: clients can no longer write entries themselves; only the database's own functions
-- and triggers do.
drop policy activity_log_insert on public.activity_log;
drop policy activity_log_select on public.activity_log;
create policy activity_log_select on public.activity_log for select to authenticated
  using (public.has_role(organization_id, array['owner', 'admin', 'commissary_manager', 'outlet_manager']));

create function public.activity_log_locked() returns trigger
language plpgsql as $$
begin
  -- Entries go only when their whole company is deleted.
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;
  raise exception 'Activity log entries can''t be changed or deleted' using errcode = '42501';
end $$;

create trigger activity_log_locked
  before update or delete on public.activity_log
  for each row execute function public.activity_log_locked();

-- Only the fields that changed, as {"field": {"from": old, "to": new}}.
create function public.jsonb_changes(o jsonb, n jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', o -> k, 'to', n -> k)), '{}'::jsonb)
  from jsonb_object_keys(n) k
  where k not in ('updated_at', 'qty_remaining') and (o -> k) is distinct from (n -> k);
$$;

create function public.activity_label(p_table text, r jsonb) returns text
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
    else
      v := r ->> 'name';
  end case;
  return v;
end $$;

-- The one trigger behind every table below. Entity names are the singular table name.
create function public.log_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_entity text := case tg_table_name
    when 'menu_prices' then 'menu_price'
    when 'discount_rules' then 'discount_rule'
    when 'organization_invites' then 'invite'
    when 'memberships' then 'member'
    when 'storage_areas' then 'storage_area'
    when 'stock_movements' then 'stock'
    when 'businesses' then 'business'
    else rtrim(tg_table_name, 's') end;
  v_action text := lower(tg_op);
  v_id uuid;
  v_details jsonb;
begin
  if tg_op = 'UPDATE' then
    v_details := jsonb_build_object('changes', public.jsonb_changes(o, n));
    if v_details -> 'changes' = '{}'::jsonb then return null; end if;
  elsif tg_op = 'INSERT' then
    v_details := jsonb_build_object('new', n - 'organization_id');
  else
    v_details := jsonb_build_object('old', o - 'organization_id');
  end if;
  if v_action = 'insert' then v_action := 'create'; end if;

  case tg_table_name
    when 'menu_prices' then v_id := (r ->> 'item_id')::uuid;
    when 'memberships' then v_id := (r ->> 'user_id')::uuid;
    when 'stock_movements' then
      -- Sales, voids and deliveries already have their own entry; this covers the rest.
      if (r ->> 'type') in ('consume', 'sell', 'dispatch', 'receive') or (r ->> 'ref_table') = 'sales' then
        return null;
      end if;
      v_action := r ->> 'type';
      v_id := (r ->> 'batch_id')::uuid;
      v_details := jsonb_build_object('qty', (r -> 'qty'), 'reason', r -> 'reason');
    when 'sales' then
      v_action := 'sell';
      v_id := (r ->> 'id')::uuid;
      v_details := jsonb_build_object('total_centavos', r -> 'total_centavos', 'discount_centavos', r -> 'discount_centavos');
    when 'organizations' then
      v_id := (r ->> 'id')::uuid;
    else
      v_id := (r ->> 'id')::uuid;
  end case;

  insert into activity_log(organization_id, actor_id, action, entity, entity_id, label, details)
    values (case when tg_table_name = 'organizations' then v_id else (r ->> 'organization_id')::uuid end,
            auth.uid(), v_action, v_entity, v_id, public.activity_label(tg_table_name, r), v_details);
  return null;
end $$;

-- Settings and master data: every add, change and delete.
create trigger items_activity after insert or update or delete on public.items
  for each row execute function public.log_activity();
create trigger menu_prices_activity after insert or update or delete on public.menu_prices
  for each row execute function public.log_activity();
create trigger discount_rules_activity after insert or update or delete on public.discount_rules
  for each row execute function public.log_activity();
create trigger locations_activity after insert or update or delete on public.locations
  for each row execute function public.log_activity();
create trigger businesses_activity after insert or update or delete on public.businesses
  for each row execute function public.log_activity();
create trigger storage_areas_activity after insert or update or delete on public.storage_areas
  for each row execute function public.log_activity();
create trigger organizations_activity after update on public.organizations
  for each row execute function public.log_activity();
-- Team: role changes and removals (joining is logged when the invite is accepted), and
-- invites sent or withdrawn.
create trigger memberships_activity after update or delete on public.memberships
  for each row execute function public.log_activity();
create trigger organization_invites_activity after insert or delete on public.organization_invites
  for each row execute function public.log_activity();
-- Day-to-day: each sale, and stock received, produced, written off or adjusted. Voids and
-- deliveries are logged by void_sale, dispatch_transfer and receive_transfer.
create trigger sales_activity after insert on public.sales
  for each row execute function public.log_activity();
create trigger stock_movements_activity after insert on public.stock_movements
  for each row execute function public.log_activity();

-- Reading the log -----------------------------------------------------------------------------

-- One page of the log, newest first, with the user's email and a label for entries written
-- before labels existed. Filters: date range (in Manila time), user, and kinds of record.
create function public.activity_feed(
  p_org uuid,
  p_from date default null,
  p_to date default null,
  p_actor uuid default null,
  p_entities text[] default null,
  p_limit integer default 50,
  p_offset integer default 0
) returns table (
  id bigint, created_at timestamptz, actor_id uuid, actor_email text, action text, entity text,
  entity_id uuid, label text, details jsonb, total bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_role(p_org, array['owner', 'admin', 'commissary_manager', 'outlet_manager']);
  return query
    select a.id, a.created_at, a.actor_id, u.email::text, a.action, a.entity, a.entity_id,
           coalesce(a.label,
             case a.entity
               when 'sale' then (select 'Slip #' || s.slip_no || ' at ' || l.name from sales s join locations l on l.id = s.location_id where s.id = a.entity_id)
               when 'transfer' then (select 'Delivery to ' || l.name || ' for ' || to_char(t.delivery_date, 'Mon DD') from transfers t join locations l on l.id = t.to_location_id where t.id = a.entity_id)
               when 'organization' then (select o.name from organizations o where o.id = a.entity_id)
               when 'invite' then (select i.email from organization_invites i where i.id = a.entity_id)
             end),
           a.details, count(*) over ()
      from activity_log a
      left join auth.users u on u.id = a.actor_id
     where a.organization_id = p_org
       and (p_from is null or a.created_at >= (p_from::timestamp at time zone 'Asia/Manila'))
       and (p_to is null or a.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila'))
       and (p_actor is null or a.actor_id = p_actor)
       and (p_entities is null or a.entity = any(p_entities))
     order by a.created_at desc, a.id desc
     limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Everyone who appears in the log or belongs to the company, for the "who" filter.
create function public.activity_people(p_org uuid)
returns table (user_id uuid, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_role(p_org, array['owner', 'admin', 'commissary_manager', 'outlet_manager']);
  return query
    select distinct u.id, u.email::text
      from auth.users u
     where u.id in (select m.user_id from memberships m where m.organization_id = p_org
                    union select a.actor_id from activity_log a where a.organization_id = p_org)
     order by 2;
end $$;
