-- Stock engine: every stock change goes through one of these functions, which check the
-- user's role, pick batches first-expiring-first, and write stock movements. Clients never
-- edit batch quantities directly (see foundation migration).

-- Helpers -------------------------------------------------------------------------------

create function public.assert_role(org uuid, roles text[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role(org, roles) then
    raise exception 'Your role cannot do this' using errcode = '42501';
  end if;
end;
$$;

-- Today's date where the location is, so "expires today" follows the outlet's clock.
create function public.location_today(p_location uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone l.timezone)::date from locations l where l.id = p_location;
$$;

create function public.location_org(p_location uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare org uuid;
begin
  select organization_id into org from locations where id = p_location;
  if org is null or not public.is_member(org) then
    raise exception 'Location not found' using errcode = '22023';
  end if;
  return org;
end;
$$;

-- Takes p_qty of an item from a location's sellable batches, earliest expiry first,
-- writing one negative movement per batch touched. Internal: not callable by clients.
create function public.consume_fifo(
  p_org uuid, p_location uuid, p_item uuid, p_qty numeric, p_type text,
  p_reason text, p_ref_table text, p_ref_id uuid, p_on_date date
) returns table (batch_id uuid, qty numeric, unit_cost_centavos bigint, made_date date, expiry_date date)
language plpgsql security definer set search_path = public as $$
declare
  remaining numeric := p_qty;
  b record;
  take numeric;
begin
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;

  for b in
    select x.id, x.qty_remaining, x.unit_cost_centavos, x.made_date, x.expiry_date
      from batches x
     where x.organization_id = p_org and x.location_id = p_location and x.item_id = p_item
       and x.qty_remaining > 0 and (x.expiry_date is null or x.expiry_date >= p_on_date)
     order by x.expiry_date nulls last, x.made_date, x.created_at
     for update
  loop
    exit when remaining <= 0;
    take := least(b.qty_remaining, remaining);
    insert into stock_movements(organization_id, batch_id, type, qty, reason, ref_table, ref_id)
      values (p_org, b.id, p_type, -take, p_reason, p_ref_table, p_ref_id);
    remaining := remaining - take;
    batch_id := b.id; qty := take; unit_cost_centavos := b.unit_cost_centavos;
    made_date := b.made_date; expiry_date := b.expiry_date;
    return next;
  end loop;

  if remaining > 0 then
    raise exception 'Not enough stock: short by %', remaining using errcode = '23514';
  end if;
end;
$$;
revoke all on function public.consume_fifo(uuid, uuid, uuid, numeric, text, text, text, uuid, date) from public;

create function public.default_expiry(p_item uuid, p_made date) returns date
language sql stable security definer set search_path = public as $$
  select case when i.shelf_life_days is null then null else p_made + (i.shelf_life_days - 1) end
    from items i where i.id = p_item;
$$;

-- Supplier receiving ------------------------------------------------------------------

create function public.receive_supplier_stock(
  p_location uuid, p_item uuid, p_qty numeric, p_unit_cost_centavos bigint,
  p_made_date date default null, p_expiry_date date default null,
  p_storage_area uuid default null, p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  made date := coalesce(p_made_date, public.location_today(p_location));
  new_batch uuid;
begin
  perform public.assert_role(org, array['owner', 'admin', 'commissary_manager', 'outlet_manager']);
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;
  insert into batches(organization_id, item_id, location_id, storage_area_id, source, made_date, expiry_date, unit_cost_centavos)
    values (org, p_item, p_location, p_storage_area, 'supplier', made,
            coalesce(p_expiry_date, public.default_expiry(p_item, made)), coalesce(p_unit_cost_centavos, 0))
    returning id into new_batch;
  insert into stock_movements(organization_id, batch_id, type, qty, reason)
    values (org, new_batch, 'supplier_receipt', p_qty, p_note);
  -- Latest purchase cost becomes the item's cost for recipe costing.
  update items set cost_centavos = coalesce(p_unit_cost_centavos, cost_centavos)
   where id = p_item and organization_id = org;
  return new_batch;
end;
$$;

-- Production ----------------------------------------------------------------------------

-- p_inputs: [{"item_id": "...", "qty": 2.5}, ...]. The output batch's unit cost is the
-- cost of the inputs used divided by the quantity produced.
create function public.record_production(
  p_location uuid, p_output_item uuid, p_qty numeric, p_inputs jsonb default '[]'::jsonb,
  p_made_date date default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  made date := coalesce(p_made_date, public.location_today(p_location));
  run_id uuid := gen_random_uuid();
  input jsonb;
  used record;
  total_cost numeric := 0;
  new_batch uuid;
begin
  perform public.assert_role(org, array['owner', 'admin', 'commissary_manager', 'outlet_manager']);
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;

  for input in select * from jsonb_array_elements(coalesce(p_inputs, '[]'::jsonb)) loop
    for used in
      select * from public.consume_fifo(org, p_location, (input ->> 'item_id')::uuid, (input ->> 'qty')::numeric,
                                        'consume', 'production', 'production', run_id, made)
    loop
      total_cost := total_cost + used.qty * used.unit_cost_centavos;
    end loop;
  end loop;

  insert into batches(organization_id, item_id, location_id, source, made_date, expiry_date, unit_cost_centavos)
    values (org, p_output_item, p_location, 'production', made, public.default_expiry(p_output_item, made),
            round(total_cost / p_qty))
    returning id into new_batch;
  insert into stock_movements(organization_id, batch_id, type, qty, reason, ref_table, ref_id)
    values (org, new_batch, 'produce', p_qty, 'production', 'production', run_id);
  return new_batch;
end;
$$;

-- Stock out: sales, waste, floor issues and adjustments -------------------------------

-- First-expiring-first removal. Any member can record a sale; other kinds need a manager.
create function public.record_stock_out(
  p_location uuid, p_item uuid, p_qty numeric, p_type text, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_location);
  result jsonb;
begin
  if p_type not in ('sell', 'waste', 'issue', 'adjust') then
    raise exception 'Unknown stock-out type: %', p_type using errcode = '22023';
  end if;
  if p_type = 'sell' then
    perform public.assert_role(org, array['owner', 'admin', 'outlet_manager', 'cashier', 'sales']);
  else
    perform public.assert_role(org, array['owner', 'admin', 'commissary_manager', 'outlet_manager']);
  end if;
  if p_type in ('waste', 'adjust') and coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required for waste and adjustments' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('batch_id', c.batch_id, 'qty', c.qty)), '[]'::jsonb) into result
    from public.consume_fifo(org, p_location, p_item, p_qty, p_type, p_reason, null, null,
                             public.location_today(p_location)) c;
  return result;
end;
$$;

-- Waste from one specific batch, including expired ones (which FIFO selling skips).
create function public.record_batch_waste(p_batch uuid, p_qty numeric, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare b batches%rowtype;
begin
  select * into b from batches where id = p_batch for update;
  if not found or not public.is_member(b.organization_id) then
    raise exception 'Batch not found' using errcode = '22023';
  end if;
  perform public.assert_role(b.organization_id, array['owner', 'admin', 'commissary_manager', 'outlet_manager']);
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required for waste' using errcode = '22023';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;
  insert into stock_movements(organization_id, batch_id, type, qty, reason)
    values (b.organization_id, b.id, 'waste', -p_qty, p_reason);
end;
$$;

-- Transfers -----------------------------------------------------------------------------

-- p_lines: [{"item_id": "...", "qty": 24}, ...]. Stock leaves the source now, first-expiring
-- first; each batch used becomes its own transfer line so dates and cost travel with it.
create function public.dispatch_transfer(
  p_from uuid, p_to uuid, p_delivery_date date, p_lines jsonb, p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.location_org(p_from);
  t_id uuid;
  line jsonb;
  used record;
begin
  perform public.assert_role(org, array['owner', 'admin', 'commissary_manager']);
  if public.location_org(p_to) <> org then
    raise exception 'Destination is not in this organization' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one item to dispatch' using errcode = '22023';
  end if;

  insert into transfers(organization_id, from_location_id, to_location_id, status, delivery_date, sent_at, sent_by, note)
    values (org, p_from, p_to, 'sent', p_delivery_date, now(), auth.uid(), p_note)
    returning id into t_id;

  for line in select * from jsonb_array_elements(p_lines) loop
    for used in
      select * from public.consume_fifo(org, p_from, (line ->> 'item_id')::uuid, (line ->> 'qty')::numeric,
                                        'dispatch', null, 'transfers', t_id, public.location_today(p_from))
    loop
      insert into transfer_lines(organization_id, transfer_id, item_id, from_batch_id, qty_sent, unit_cost_centavos)
        values (org, t_id, (line ->> 'item_id')::uuid, used.batch_id, used.qty, used.unit_cost_centavos);
    end loop;
  end loop;

  insert into activity_log(organization_id, actor_id, action, entity, entity_id)
    values (org, auth.uid(), 'dispatch', 'transfer', t_id);
  return t_id;
end;
$$;

-- p_received: [{"line_id": "...", "qty_received": 22}, ...]; lines left out count as received in full.
-- Any short line marks the transfer as disputed for the commissary manager to resolve.
create function public.receive_transfer(p_transfer uuid, p_received jsonb default '[]'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  t transfers%rowtype;
  l record;
  got numeric;
  src batches%rowtype;
  new_batch uuid;
  short boolean := false;
begin
  select * into t from transfers where id = p_transfer for update;
  if not found or not public.is_member(t.organization_id) then
    raise exception 'Transfer not found' using errcode = '22023';
  end if;
  perform public.assert_role(t.organization_id, array['owner', 'admin', 'outlet_manager', 'commissary_manager']);
  if t.status <> 'sent' then
    raise exception 'This delivery was already %', t.status using errcode = '22023';
  end if;

  for l in select * from transfer_lines where transfer_id = t.id order by id loop
    select (r ->> 'qty_received')::numeric into got
      from jsonb_array_elements(coalesce(p_received, '[]'::jsonb)) r
     where (r ->> 'line_id')::uuid = l.id;
    got := coalesce(got, l.qty_sent);
    if got < 0 or got > l.qty_sent then
      raise exception 'Received quantity must be between 0 and %', l.qty_sent using errcode = '22023';
    end if;
    if got < l.qty_sent then short := true; end if;
    update transfer_lines set qty_received = got where id = l.id;

    if got > 0 then
      select * into src from batches where id = l.from_batch_id;
      insert into batches(organization_id, item_id, location_id, source, made_date, expiry_date, unit_cost_centavos)
        values (t.organization_id, l.item_id, t.to_location_id, 'transfer',
                coalesce(src.made_date, t.delivery_date), src.expiry_date, l.unit_cost_centavos)
        returning id into new_batch;
      insert into stock_movements(organization_id, batch_id, type, qty, ref_table, ref_id)
        values (t.organization_id, new_batch, 'receive', got, 'transfers', t.id);
    end if;
  end loop;

  update transfers
     set status = case when short then 'disputed' else 'received' end,
         received_at = now(), received_by = auth.uid()
   where id = t.id;
  insert into activity_log(organization_id, actor_id, action, entity, entity_id, details)
    values (t.organization_id, auth.uid(), 'receive', 'transfer', t.id, jsonb_build_object('short', short));
  return case when short then 'disputed' else 'received' end;
end;
$$;

-- Transfers are now only created and received through the functions above.
drop policy transfers_insert on public.transfers;
drop policy transfers_update on public.transfers;
drop policy transfer_lines_insert on public.transfer_lines;
drop policy transfer_lines_update on public.transfer_lines;

-- Client-callable functions.
do $$
declare f text;
begin
  foreach f in array array[
    'public.receive_supplier_stock(uuid, uuid, numeric, bigint, date, date, uuid, text)',
    'public.record_production(uuid, uuid, numeric, jsonb, date)',
    'public.record_stock_out(uuid, uuid, numeric, text, text)',
    'public.record_batch_waste(uuid, numeric, text)',
    'public.dispatch_transfer(uuid, uuid, date, jsonb, text)',
    'public.receive_transfer(uuid, jsonb)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Views (security_invoker: they follow the caller's row-level security) -----------------

create view public.stock_on_hand with (security_invoker = true) as
select b.organization_id, b.location_id, b.item_id,
       sum(b.qty_remaining) as qty,
       min(b.expiry_date) filter (where b.qty_remaining > 0) as next_expiry,
       sum(b.qty_remaining * b.unit_cost_centavos) as value_centavos
  from public.batches b
 where b.qty_remaining > 0
 group by b.organization_id, b.location_id, b.item_id;

-- Each batch with stock, and whether it is expired, expires today or tomorrow, at its location.
create view public.batch_expiry_status with (security_invoker = true) as
select b.id as batch_id, b.organization_id, b.location_id, b.item_id, b.qty_remaining,
       b.made_date, b.expiry_date,
       case
         when b.expiry_date is null then 'no_expiry'
         when b.expiry_date < (now() at time zone l.timezone)::date then 'expired'
         when b.expiry_date = (now() at time zone l.timezone)::date then 'expires_today'
         when b.expiry_date = (now() at time zone l.timezone)::date + 1 then 'expires_tomorrow'
         else 'ok'
       end as status
  from public.batches b
  join public.locations l on l.id = b.location_id
 where b.qty_remaining > 0;

grant select on public.stock_on_hand, public.batch_expiry_status to authenticated;
