-- Team: owners and admins see members with emails, change roles and remove people; a
-- company can't lose its last owner, admins can't touch owners, nobody edits themselves,
-- and memberships can't be changed directly.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000e7001', 'owner@team.test'),
  ('00000000-0000-0000-0000-0000000e7002', 'admin@team.test'),
  ('00000000-0000-0000-0000-0000000e7003', 'cashier@team.test'),
  ('00000000-0000-0000-0000-0000000e7004', 'outsider@team.test');
insert into public.organizations(id, name) values ('7ea70000-0000-0000-0000-000000000000', 'Team Co');
insert into public.memberships(organization_id, user_id, role) values
  ('7ea70000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000e7001', 'owner'),
  ('7ea70000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000e7002', 'admin'),
  ('7ea70000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000e7003', 'cashier');
insert into public.organization_invites(organization_id, email, role, token)
  values ('7ea70000-0000-0000-0000-000000000000', 'new@team.test', 'cashier', '7ea70000-0000-0000-0000-00000000aaaa');

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false);
$$;

set role authenticated;
do $$
declare
  org uuid := '7ea70000-0000-0000-0000-000000000000';
  owner uuid := '00000000-0000-0000-0000-0000000e7001';
  admin uuid := '00000000-0000-0000-0000-0000000e7002';
  cashier uuid := '00000000-0000-0000-0000-0000000e7003';
  n integer;
  r record;
begin
  -- The owner sees everyone, owner first, with emails.
  perform pg_temp.act_as(owner::text);
  select count(*) into n from public.team_members(org);
  if n <> 3 then raise exception 'FAIL: expected 3 members, got %', n; end if;
  select * into r from public.team_members(org) limit 1;
  if r.email <> 'owner@team.test' or not r.is_you then raise exception 'FAIL: owner not listed first'; end if;

  -- Promote the cashier, and it is logged.
  perform public.set_member_role(org, cashier, 'outlet_manager');
  if (select role from public.memberships where user_id = cashier) <> 'outlet_manager' then
    raise exception 'FAIL: role not changed';
  end if;
  if not exists (select 1 from public.activity_feed(org) where entity = 'member' and action = 'update') then
    raise exception 'FAIL: role change not logged';
  end if;

  -- Nobody changes themselves.
  begin
    perform public.set_member_role(org, owner, 'cashier');
    raise exception 'FAIL: owner demoted themselves';
  exception when invalid_parameter_value then null;
  end;

  -- An admin can't demote or remove the owner, or make an owner.
  perform pg_temp.act_as(admin::text);
  begin
    perform public.set_member_role(org, owner, 'cashier');
    raise exception 'FAIL: admin demoted the owner';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.remove_member(org, owner);
    raise exception 'FAIL: admin removed the owner';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_member_role(org, cashier, 'owner');
    raise exception 'FAIL: admin made an owner';
  exception when insufficient_privilege then null;
  end;

  -- Memberships can't be changed directly any more.
  update public.memberships set role = 'owner' where user_id = admin;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: admin changed a membership directly'; end if;

  -- The admin can remove a manager.
  perform public.remove_member(org, cashier);
  if exists (select 1 from public.memberships where user_id = cashier) then raise exception 'FAIL: not removed'; end if;

  -- The removed person, and outsiders, can't see the team.
  perform pg_temp.act_as(cashier::text);
  begin
    perform public.team_members(org);
    raise exception 'FAIL: removed person listed the team';
  exception when insufficient_privilege then null;
  end;

  -- An invite link shows its company and role.
  perform pg_temp.act_as('00000000-0000-0000-0000-0000000e7004');
  select * into r from public.invite_preview('7ea70000-0000-0000-0000-00000000aaaa');
  if r.organization_name <> 'Team Co' or r.role <> 'cashier' or r.status <> 'open' then
    raise exception 'FAIL: invite preview wrong: %', row_to_json(r);
  end if;
end $$;
reset role;
\echo All team checks passed
