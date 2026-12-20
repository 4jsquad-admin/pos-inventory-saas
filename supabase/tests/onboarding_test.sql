-- Signup and invites. Runs after rls_test.sql on the same database.
\set ON_ERROR_STOP on

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'cashier@example.com'),
  ('00000000-0000-0000-0000-0000000000f3', 'stranger@example.com');

set role authenticated;

-- Signed-out users cannot create an organization.
do $$ begin
  perform set_config('request.jwt.claim.sub', '', false);
  begin
    perform public.create_organization('Nobody Inc');
    raise exception 'FAIL: signed-out user created an organization';
  exception when sqlstate '28000' then null;
  end;
end $$;

-- Owner signs up with a cafe and gets owner rights, a commissary and an outlet.
do $$ declare org uuid; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
  perform set_config('request.jwt.claims', '{"email":"owner@example.com"}', false);
  org := public.create_organization('Sample Foods', 'Sample Cafe', 'item', 'Cafe Main', 'Central Kitchen');
  perform set_config('test.org', org::text, false);
  if not public.has_role(org, array['owner']) then raise exception 'FAIL: creator is not owner'; end if;
  if (select count(*) from public.locations where organization_id = org) <> 2 then
    raise exception 'FAIL: expected a commissary and an outlet';
  end if;
  if not exists (select 1 from public.locations where organization_id = org and type = 'outlet' and name = 'Cafe Main') then
    raise exception 'FAIL: outlet not created';
  end if;
  insert into public.organization_invites(organization_id, email, role) values (org, 'Cashier@Example.com', 'cashier');
end $$;

-- A different signed-in user cannot use the cashier's invite.
do $$ declare tok uuid; begin
  reset role;
  select token into tok from public.organization_invites where organization_id = current_setting('test.org')::uuid;
  perform set_config('test.token', tok::text, false);
  set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', false);
  perform set_config('request.jwt.claims', '{"email":"stranger@example.com"}', false);
  begin
    perform public.accept_invite(tok);
    raise exception 'FAIL: wrong email accepted an invite';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.organizations where id = current_setting('test.org')::uuid) then
    raise exception 'FAIL: stranger can see the organization';
  end if;
end $$;

-- The cashier accepts, can see the organization, and cannot reuse the invite or invite others.
do $$ declare org uuid := current_setting('test.org')::uuid; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
  perform set_config('request.jwt.claims', '{"email":"cashier@example.com"}', false);
  if public.accept_invite(current_setting('test.token')::uuid) <> org then
    raise exception 'FAIL: accept returned the wrong organization';
  end if;
  if not public.has_role(org, array['cashier']) then raise exception 'FAIL: cashier role not granted'; end if;
  begin
    perform public.accept_invite(current_setting('test.token')::uuid);
    raise exception 'FAIL: invite accepted twice';
  exception when sqlstate '22023' then null;
  end;
  begin
    insert into public.organization_invites(organization_id, email, role) values (org, 'friend@example.com', 'admin');
    raise exception 'FAIL: cashier sent an invite';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select 'All onboarding checks passed' as result;
