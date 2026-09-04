-- 0017_usage_events.sql — privacy-minimized member activity ledger.
-- Stores identity, bounded route and resource labels only. No request/response
-- content, network address or browser fingerprint is collected.

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_kind text not null check (event_kind in ('page_view', 'feature_request')),
  route text not null check (
    length(route) >= 1 and length(route) <= 240
    and route ~ '^/[A-Za-z0-9._/-]*$'
  ),
  http_method text not null check (http_method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  resource_type text not null check (length(resource_type) between 1 and 40),
  resource_id text not null check (length(resource_id) between 1 and 120),
  created_at timestamptz not null default now()
);

create index if not exists usage_events_user_created_idx
  on public.usage_events (user_id, created_at desc);
create index if not exists usage_events_created_idx
  on public.usage_events (created_at desc);

alter table public.usage_events enable row level security;
revoke all on table public.usage_events from anon, authenticated;
grant select, insert on table public.usage_events to authenticated;
grant all on table public.usage_events to service_role;

drop policy if exists usage_events_self_insert on public.usage_events;
create policy usage_events_self_insert on public.usage_events
  for insert to authenticated
  with check ((select auth.uid()) is not null and (select auth.uid()) = user_id);

drop policy if exists usage_events_self_or_admin_read on public.usage_events;
create policy usage_events_self_or_admin_read on public.usage_events
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

create or replace function public.usage_events_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'usage_events is append-only';
end;
$$;

drop trigger if exists usage_events_append_only_trg on public.usage_events;
create trigger usage_events_append_only_trg
  before update or delete on public.usage_events
  for each row execute function public.usage_events_append_only();

revoke execute on function public.usage_events_append_only() from public, anon, authenticated;

comment on table public.usage_events is
  'Append-only activity ledger: member identity, page/API route, method and coarse resource label only.';

-- Atomic bootstrap for an explicitly invited organization member. This is not
-- exposed to browser roles: only the trusted service role may invoke it, and
-- the actor must resolve to the active singleton admin.
create or replace function public.policy_provision_member(
  p_target uuid,
  p_actor uuid,
  p_github_login text,
  p_correlation text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_login text := lower(trim(coalesce(p_github_login, '')));
begin
  if p_target is null or p_actor is null or v_login = '' or length(v_login) > 100 then
    raise exception 'INVALID_MEMBER_PROVISION_REQUEST' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_actor and role = 'admin' and status = 'active'
  ) then
    raise exception 'MEMBER_PROVISION_REQUIRES_ADMIN' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users where id = p_target) then
    raise exception 'MEMBER_AUTH_USER_NOT_FOUND' using errcode = '23503';
  end if;

  insert into public.profiles (id, status, role, tier)
  values (p_target, 'active', null, 'free')
  on conflict (id) do update set status = 'active';

  insert into public.access_grants (
    subject_user_id, resource_kind, resource_id, effect, origin, granted_by
  )
  select p_target, grant_row.resource_kind, grant_row.resource_id, 'allow', 'member_invite', p_actor
  from (values
    ('model_category', 'all-models'),
    ('app_category', 'all-apps'),
    ('skill', 'model.run'),
    ('skill', 'run.read_own'),
    ('skill', 'run.export_own'),
    ('model', 'valuation-model-core'),
    ('model', 'cxmt-double-band'),
    ('model', 'dc-platform'),
    ('model', 'signals'),
    ('skill', 'investment.buffett-system-flow')
  ) as grant_row(resource_kind, resource_id)
  on conflict (subject_user_id, resource_kind, resource_id, effect) do nothing;

  insert into public.admin_audit_events (
    event_type, actor, subject_user_id, purpose_code, detail
  ) values (
    'member_access_provisioned',
    p_actor,
    p_target,
    'organization_member_invite',
    jsonb_build_object(
      'github_login', v_login,
      'grant_count', 10,
      'correlation_id', p_correlation
    )
  ) returning id into v_event_id;

  return v_event_id;
end;
$$;

revoke execute on function public.policy_provision_member(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.policy_provision_member(uuid, uuid, text, text)
  to service_role;
