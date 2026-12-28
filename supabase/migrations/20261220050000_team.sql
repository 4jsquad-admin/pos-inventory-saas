-- Team: list members with their emails, change roles and remove people, all through checked
-- functions so a company can never lose its last owner, an admin can't touch an owner, and
-- nobody changes their own role. Invites keep using organization_invites directly.

-- Membership changes now go only through the functions below (and create_organization /
-- accept_invite), never straight from the app.
drop policy members_manage on public.memberships;

create function public.team_members(p_org uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz, is_you boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_role(p_org, array['owner', 'admin']);
  return query
    select m.user_id, u.email::text, m.role, m.created_at, m.user_id = auth.uid()
      from memberships m
      left join auth.users u on u.id = m.user_id
     where m.organization_id = p_org
     order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.email;
end $$;

-- Shared checks for changing or removing someone. Returns their current role.
create function public.team_guard(p_org uuid, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  perform public.assert_role(p_org, array['owner', 'admin']);
  if p_user = auth.uid() then
    raise exception 'You can''t change or remove yourself. Ask another owner.' using errcode = '22023';
  end if;
  select m.role into v_role from memberships m where m.organization_id = p_org and m.user_id = p_user for update;
  if not found then
    raise exception 'That person isn''t on this team' using errcode = '22023';
  end if;
  if v_role = 'owner' and not public.has_role(p_org, array['owner']) then
    raise exception 'Only an owner can change or remove another owner' using errcode = '42501';
  end if;
  return v_role;
end $$;

create function public.set_member_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old text := public.team_guard(p_org, p_user);
begin
  if p_role not in ('owner', 'admin', 'sales', 'collector', 'commissary_manager', 'outlet_manager', 'cashier') then
    raise exception 'Unknown role' using errcode = '22023';
  end if;
  if p_role = 'owner' and not public.has_role(p_org, array['owner']) then
    raise exception 'Only an owner can make someone an owner' using errcode = '42501';
  end if;
  if v_old = p_role then return; end if;
  update memberships set role = p_role where organization_id = p_org and user_id = p_user;
end $$;

create function public.remove_member(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.team_guard(p_org, p_user);
  delete from memberships where organization_id = p_org and user_id = p_user;
end $$;

-- What an invite is for, so the person opening the link sees the company and role before
-- accepting. Only the link's holder knows the token.
create function public.invite_preview(invite_token uuid)
returns table (organization_name text, role text, email text, status text)
language sql stable security definer set search_path = public as $$
  select o.name, i.role, i.email,
         case when i.accepted_at is not null then 'used' when i.expires_at < now() then 'expired' else 'open' end
    from organization_invites i join organizations o on o.id = i.organization_id
   where i.token = invite_token;
$$;

revoke all on function public.team_members(uuid) from public;
revoke all on function public.team_guard(uuid, uuid) from public;
revoke all on function public.set_member_role(uuid, uuid, text) from public;
revoke all on function public.remove_member(uuid, uuid) from public;
revoke all on function public.invite_preview(uuid) from public;
grant execute on function public.team_members(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.invite_preview(uuid) to authenticated;
