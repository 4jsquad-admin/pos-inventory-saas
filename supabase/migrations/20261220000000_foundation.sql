-- Foundation: tenants, users, businesses, locations, items, batches, stock movements, transfers.
-- Every tenant-owned row carries organization_id, and row-level security limits each user
-- to the organizations they belong to. Child rows reference parents by (organization_id, id)
-- so a row can never point at another tenant's data.

create extension if not exists pgcrypto;

-- Tenants and membership --------------------------------------------------------------

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  plan text not null default 'trial',
  country_code char(2) not null default 'PH',
  currency char(3) not null default 'PHP',
  created_at timestamptz not null default now()
);

create table public.memberships (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in (
    'owner', 'admin', 'sales', 'collector', 'commissary_manager', 'outlet_manager', 'cashier'
  )),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index memberships_user_idx on public.memberships(user_id);

-- Helpers used by policies. SECURITY DEFINER so they can read memberships without
-- recursing into its own policies; search_path pinned for safety.
create function public.is_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m where m.organization_id = org and m.user_id = auth.uid()
  );
$$;

create function public.has_role(org uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = auth.uid() and m.role = any(roles)
  );
$$;

-- Businesses and locations ------------------------------------------------------------

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  pos_mode text not null check (pos_mode in ('item', 'combo', 'per_head')),
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  business_id uuid,
  type text not null check (type in ('commissary', 'outlet')),
  name text not null,
  timezone text not null default 'Asia/Manila',
  opening_time time,
  closing_time time,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, business_id) references public.businesses(organization_id, id),
  check ((type = 'commissary' and business_id is null) or (type = 'outlet' and business_id is not null))
);

create table public.storage_areas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  location_id uuid not null,
  name text not null,
  kind text not null check (kind in ('dry', 'chiller', 'freezer', 'display')),
  unique (organization_id, id),
  foreign key (organization_id, location_id) references public.locations(organization_id, id) on delete cascade
);

-- Items -------------------------------------------------------------------------------

create table public.items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  type text not null check (type in ('raw', 'packaging', 'finished', 'menu')),
  category text,
  unit text not null default 'pc',
  cost_centavos bigint not null default 0 check (cost_centavos >= 0),
  shelf_life_days integer check (shelf_life_days is null or shelf_life_days >= 1),
  holding_hours numeric(5,2) check (holding_hours is null or holding_hours > 0),
  par_level numeric(12,3) check (par_level is null or par_level >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, name)
);

-- Batches (lots) and stock movements -------------------------------------------------

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  item_id uuid not null,
  location_id uuid not null,
  storage_area_id uuid,
  source text not null check (source in ('supplier', 'production', 'transfer', 'adjustment')),
  qty_remaining numeric(12,3) not null default 0 check (qty_remaining >= 0),
  made_date date not null,
  expiry_date date,
  unit_cost_centavos bigint not null default 0 check (unit_cost_centavos >= 0),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, item_id) references public.items(organization_id, id),
  foreign key (organization_id, location_id) references public.locations(organization_id, id),
  foreign key (organization_id, storage_area_id) references public.storage_areas(organization_id, id),
  check (expiry_date is null or expiry_date >= made_date)
);
create index batches_stock_idx on public.batches(organization_id, location_id, item_id, expiry_date)
  where qty_remaining > 0;

create table public.stock_movements (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  batch_id uuid not null,
  type text not null check (type in (
    'supplier_receipt', 'produce', 'consume', 'dispatch', 'receive', 'sell', 'issue',
    'waste', 'carry_over', 'customer_return', 'adjust'
  )),
  -- Signed: positive adds stock to the batch, negative removes it.
  qty numeric(12,3) not null check (qty <> 0),
  reason text,
  ref_table text,
  ref_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (organization_id, batch_id) references public.batches(organization_id, id)
);
create index stock_movements_batch_idx on public.stock_movements(organization_id, batch_id, created_at);

-- Applying a movement updates the batch in the same transaction; the batch's
-- non-negative check stops stock from going below zero.
-- SECURITY DEFINER: clients cannot update batches directly; stock only changes here.
create function public.apply_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.batches
     set qty_remaining = qty_remaining + new.qty
   where id = new.batch_id and organization_id = new.organization_id;
  if not found then
    raise exception 'Batch % not found for this organization', new.batch_id;
  end if;
  return new;
end;
$$;

create trigger stock_movements_apply
  after insert on public.stock_movements
  for each row execute function public.apply_stock_movement();

-- Transfers (commissary to outlet) ---------------------------------------------------

create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  from_location_id uuid not null,
  to_location_id uuid not null,
  status text not null default 'sent' check (status in ('draft', 'sent', 'received', 'disputed', 'cancelled')),
  delivery_date date not null,
  sent_at timestamptz,
  sent_by uuid,
  received_at timestamptz,
  received_by uuid,
  note text,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, from_location_id) references public.locations(organization_id, id),
  foreign key (organization_id, to_location_id) references public.locations(organization_id, id),
  check (from_location_id <> to_location_id)
);

create table public.transfer_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  transfer_id uuid not null,
  item_id uuid not null,
  from_batch_id uuid,
  qty_sent numeric(12,3) not null check (qty_sent > 0),
  qty_received numeric(12,3) check (qty_received is null or qty_received >= 0),
  unit_cost_centavos bigint not null default 0 check (unit_cost_centavos >= 0),
  note text,
  foreign key (organization_id, transfer_id) references public.transfers(organization_id, id) on delete cascade,
  foreign key (organization_id, item_id) references public.items(organization_id, id),
  foreign key (organization_id, from_batch_id) references public.batches(organization_id, id)
);

-- Activity log -------------------------------------------------------------------------

create table public.activity_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid default auth.uid(),
  action text not null,
  entity text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_log_org_idx on public.activity_log(organization_id, created_at desc);

-- Row-level security -------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.businesses enable row level security;
alter table public.locations enable row level security;
alter table public.storage_areas enable row level security;
alter table public.items enable row level security;
alter table public.batches enable row level security;
alter table public.stock_movements enable row level security;
alter table public.transfers enable row level security;
alter table public.transfer_lines enable row level security;
alter table public.activity_log enable row level security;

create policy org_select on public.organizations for select to authenticated using (public.is_member(id));
create policy org_update on public.organizations for update to authenticated
  using (public.has_role(id, array['owner'])) with check (public.has_role(id, array['owner']));
-- Organizations are created through a server-side signup flow (service role), not by clients.

create policy members_select on public.memberships for select to authenticated using (public.is_member(organization_id));
create policy members_manage on public.memberships for all to authenticated
  using (public.has_role(organization_id, array['owner', 'admin']))
  with check (public.has_role(organization_id, array['owner', 'admin']));

-- Setup tables: any member can read; owners and admins change them.
do $$
declare t text;
begin
  foreach t in array array['businesses', 'locations', 'storage_areas', 'items'] loop
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated using (public.is_member(organization_id))', t);
    execute format(
      'create policy %1$s_write on public.%1$s for all to authenticated
         using (public.has_role(organization_id, array[''owner'', ''admin'']))
         with check (public.has_role(organization_id, array[''owner'', ''admin'']))', t);
  end loop;
end $$;

-- Batches: members read and create empty batches; quantity changes only through stock movements.
create policy batches_select on public.batches for select to authenticated
  using (public.is_member(organization_id));
create policy batches_insert on public.batches for insert to authenticated
  with check (public.is_member(organization_id) and qty_remaining = 0);

-- Transfers: members read, create and update; no client deletes.
do $$
declare t text;
begin
  foreach t in array array['transfers', 'transfer_lines'] loop
    execute format(
      'create policy %1$s_select on public.%1$s for select to authenticated using (public.is_member(organization_id))', t);
    execute format(
      'create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.is_member(organization_id))', t);
    execute format(
      'create policy %1$s_update on public.%1$s for update to authenticated
         using (public.is_member(organization_id)) with check (public.is_member(organization_id))', t);
  end loop;
end $$;

-- Stock movements and the activity log are append-only for clients.
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (public.is_member(organization_id));
create policy stock_movements_insert on public.stock_movements for insert to authenticated
  with check (public.is_member(organization_id) and created_by = auth.uid());

create policy activity_log_select on public.activity_log for select to authenticated
  using (public.has_role(organization_id, array['owner', 'admin']));
create policy activity_log_insert on public.activity_log for insert to authenticated
  with check (public.is_member(organization_id) and actor_id = auth.uid());
