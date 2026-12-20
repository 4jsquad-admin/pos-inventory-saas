-- Onboarding: a signed-in user creates a client organization and becomes its owner,
-- and owners or admins invite teammates by email.

create function public.create_organization(
  org_name text,
  business_name text default null,
  business_pos_mode text default 'item',
  outlet_name text default null,
  commissary_name text default 'Commissary'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  org uuid;
  biz uuid;
begin
  if uid is null then
    raise exception 'Sign in before creating an organization' using errcode = '28000';
  end if;
  if org_name is null or length(trim(org_name)) = 0 then
    raise exception 'Organization name is required' using errcode = '22023';
  end if;

  insert into organizations(name) values (trim(org_name)) returning id into org;
  insert into memberships(organization_id, user_id, role) values (org, uid, 'owner');

  if commissary_name is not null and length(trim(commissary_name)) > 0 then
    insert into locations(organization_id, type, name) values (org, 'commissary', trim(commissary_name));
  end if;

  if business_name is not null and length(trim(business_name)) > 0 then
    insert into businesses(organization_id, name, pos_mode)
      values (org, trim(business_name), business_pos_mode)
      returning id into biz;
    insert into locations(organization_id, business_id, type, name)
      values (org, biz, 'outlet', coalesce(nullif(trim(outlet_name), ''), trim(business_name)));
  end if;

  insert into activity_log(organization_id, actor_id, action, entity, entity_id)
    values (org, uid, 'create', 'organization', org);
  return org;
end;
$$;

revoke all on function public.create_organization(text, text, text, text, text) from public;
grant execute on function public.create_organization(text, text, text, text, text) to authenticated;

-- Invites ---------------------------------------------------------------------------

create table public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  role text not null check (role in (
    'admin', 'sales', 'collector', 'commissary_manager', 'outlet_manager', 'cashier'
  )),
  token uuid not null default gen_random_uuid() unique,
  invited_by uuid default auth.uid(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid,
  created_at timestamptz not null default now()
);
create unique index organization_invites_open_idx
  on public.organization_invites(organization_id, lower(email)) where accepted_at is null;

alter table public.organization_invites enable row level security;

create policy invites_manage on public.organization_invites for all to authenticated
  using (public.has_role(organization_id, array['owner', 'admin']))
  with check (public.has_role(organization_id, array['owner', 'admin']));

-- Accepting checks that the invite is open, not expired, and addressed to the signed-in email.
create function public.accept_invite(invite_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  inv public.organization_invites%rowtype;
begin
  if uid is null then
    raise exception 'Sign in before accepting an invite' using errcode = '28000';
  end if;

  select * into inv from organization_invites where token = invite_token for update;
  if not found or inv.accepted_at is not null or inv.expires_at < now() then
    raise exception 'This invite is no longer valid' using errcode = '22023';
  end if;
  if lower(inv.email) <> user_email then
    raise exception 'This invite was sent to a different email address' using errcode = '42501';
  end if;

  insert into memberships(organization_id, user_id, role)
    values (inv.organization_id, uid, inv.role)
    on conflict (organization_id, user_id) do nothing;
  update organization_invites set accepted_at = now(), accepted_by = uid where id = inv.id;
  insert into activity_log(organization_id, actor_id, action, entity, entity_id)
    values (inv.organization_id, uid, 'accept', 'invite', inv.id);
  return inv.organization_id;
end;
$$;

revoke all on function public.accept_invite(uuid) from public;
grant execute on function public.accept_invite(uuid) to authenticated;
