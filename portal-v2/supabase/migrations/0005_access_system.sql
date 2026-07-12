-- 0005_access_system.sql — grant-based access system (RA-1, ADR-006/007/009/010).
-- Additive + a value-preserving role-domain change. Entitlements table LEFT DORMANT (no DROP).
-- Rehearse on an ISOLATED/LOCAL DB ONLY — never production.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. profiles: add lifecycle status + change role domain user|admin → admin|owner (nullable).
--    NOT purely additive (checker B2): the single existing row is role='user' (0001 default),
--    so the new CHECK would BRICK the migration. Do it in order: drop → map to NULL → add CHECK.
-- ─────────────────────────────────────────────────────────────────────────────
alter table profiles add column if not exists status text not null default 'pending';
alter table profiles drop constraint if exists profiles_status_check;
alter table profiles add constraint profiles_status_check
  check (status in ('pending','active','rejected','disabled'));

-- (1) drop old CHECK / NOT NULL / default on role
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles alter column role drop default;
alter table profiles alter column role drop not null;
-- (2) value-preserving data step: map legacy 'user' (and any non-canonical) → NULL (no effective role)
update profiles set role = null where role is not null and role not in ('admin','owner');
-- (3) add the new nullable admin|owner CHECK
alter table profiles add constraint profiles_role_check
  check (role is null or role in ('admin','owner'));

-- Exactly one admin (at-most-one), enforced structurally (ADR-007).
create unique index if not exists one_admin on profiles (role) where role = 'admin';

-- Real admin immutability (checker S2): the singleton index blocks a SECOND admin but not
-- transfer/demotion/deletion of the existing one. This trigger rejects those.
create or replace function protect_admin_role() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.role = 'admin' then
      raise exception 'admin role is immutable: cannot delete the admin profile';
    end if;
    return old;
  end if;
  -- UPDATE
  if old.role = 'admin' and new.role is distinct from 'admin' then
    raise exception 'admin role is immutable: cannot demote or transfer admin';
  end if;
  if new.role = 'admin' and old.role is distinct from 'admin' then
    if exists (select 1 from profiles where role = 'admin' and id <> new.id) then
      raise exception 'admin is a singleton: another admin already exists';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists protect_admin_role_trg on profiles;
create trigger protect_admin_role_trg before update or delete on profiles
  for each row execute function protect_admin_role();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 0003 signup trigger: new profiles are pending, no effective role.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function handle_new_user() returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, status, role) values (new.id, 'pending', null) on conflict do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. New access tables.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists resource_categories (
  kind text not null,
  category_id text not null,
  name text not null,
  status text not null default 'active',
  policy_revision int not null default 1,
  primary key (kind, category_id)
);

create table if not exists resource_category_memberships (
  category_id text not null,
  resource_kind text not null,
  resource_id text not null,
  effective_at timestamptz not null default now(),
  primary key (category_id, resource_kind, resource_id)
);

create table if not exists access_grants (
  id uuid primary key default gen_random_uuid(),
  subject_user_id uuid not null references auth.users(id) on delete cascade,
  resource_kind text not null,
  resource_id text not null,
  effect text not null default 'allow' check (effect in ('allow','deny')),
  origin text not null default 'bootstrap',
  policy_revision int not null default 1,
  effective_at timestamptz not null default now(),
  expiry timestamptz,
  granted_by uuid references auth.users(id),
  audit_event_id uuid,
  unique (subject_user_id, resource_kind, resource_id, effect)
);
create index if not exists access_grants_subject on access_grants (subject_user_id);

create table if not exists policy_change_plans (
  plan_id uuid primary key default gen_random_uuid(),
  normalized_ops jsonb not null,
  plan_hash text not null,
  actor uuid references auth.users(id),
  base_policy_revision int not null,
  status text not null default 'pending' check (status in ('pending','confirmed','applied','rejected','expired')),
  expiry timestamptz,
  idempotency_key text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists admin_audit_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  actor uuid references auth.users(id),
  subject_user_id uuid references auth.users(id),
  purpose_code text,
  detail jsonb,
  created_at timestamptz not null default now()
);

create table if not exists access_stage_policies (
  stage text not null,
  config jsonb not null,
  policy_revision int not null default 1,
  primary key (stage, policy_revision)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. RLS. Reads: subject_user_id = auth.uid() (own grants) / authenticated (catalog) /
--    is_admin() (plans+audit). Writes: NO policy ⇒ service-role only (service key bypasses RLS).
-- ─────────────────────────────────────────────────────────────────────────────
alter table resource_categories enable row level security;
alter table resource_category_memberships enable row level security;
alter table access_grants enable row level security;
alter table policy_change_plans enable row level security;
alter table admin_audit_events enable row level security;
alter table access_stage_policies enable row level security;

create policy resource_categories_read on resource_categories
  for select using (auth.role() = 'authenticated');
create policy resource_category_memberships_read on resource_category_memberships
  for select using (auth.role() = 'authenticated');
create policy access_stage_policies_read on access_stage_policies
  for select using (auth.role() = 'authenticated');

-- Owners read ONLY their own grants; admins may read all (owner-data inspection is audited by RA-3).
create policy access_grants_self_read on access_grants
  for select using (subject_user_id = auth.uid() or is_admin());

-- Plans + audit are admin-only reads.
create policy policy_change_plans_admin_read on policy_change_plans
  for select using (is_admin());
create policy admin_audit_events_admin_read on admin_audit_events
  for select using (is_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Seed the RESOURCE CATALOG (Q3) — categories + memberships only.
--    NO user-to-grant wiring here (that is bootstrap, RA-5). access_grants stays empty.
--    Resources: 5 canonical manifest model IDs + dcf + pitch (non-canonical live tools,
--    seeded as explicit resources — see V21 decision) + app osborn-model + 6 skill capabilities.
-- ─────────────────────────────────────────────────────────────────────────────
insert into resource_categories (kind, category_id, name) values
  ('model', 'all-models', 'All launch models'),
  ('app',   'all-apps',   'All apps'),
  ('skill', 'all-skills', 'All launch skills')
on conflict do nothing;

insert into resource_category_memberships (category_id, resource_kind, resource_id) values
  -- 5 canonical manifest model IDs (registry.ts) …
  ('all-models', 'model', 'msm'),
  ('all-models', 'model', 'income-hold'),
  ('all-models', 'model', 'logistics-dev-core'),
  ('all-models', 'model', 'dc-idc'),
  ('all-models', 'model', 'blth-dcf'),
  -- … plus the two non-canonical but LIVE route resources (hub-routes.ts: equity.generic-dcf → /dcf,
  --    deck.project-pitch → /pitch). Seeded as explicit model resources so no-wildcard engine can grant them.
  ('all-models', 'model', 'dcf'),
  ('all-models', 'model', 'pitch'),
  -- app
  ('all-apps', 'app', 'osborn-model'),
  -- 6 skill capabilities (ADR-006)
  ('all-skills', 'skill', 'model.run'),
  ('all-skills', 'skill', 'run.read_own'),
  ('all-skills', 'skill', 'run.export_own'),
  ('all-skills', 'skill', 'access.manage'),
  ('all-skills', 'skill', 'audit.read'),
  ('all-skills', 'skill', 'run.read_all')
on conflict do nothing;

-- Internal-beta stage policy (ADR-010, versioned config row — not a rules engine).
insert into access_stage_policies (stage, config, policy_revision) values
  ('internal_beta', jsonb_build_object(
    'signup_open', true,
    'admin_approval_required', true,
    'default_grants', 'none',
    'admin_sees_owner_data', true,
    'owner_to_owner', 'denied'
  ), 1)
on conflict do nothing;
