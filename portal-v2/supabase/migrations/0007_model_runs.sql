-- 0007_model_runs.sql — reproducible run history DB slice (spec §8.1-§8.5, ADR-005).
-- Additive + idempotent (create table/index/policy IF NOT EXISTS; DO $$ … EXCEPTION guards
-- for policies/triggers/constraints that lack native IF NOT EXISTS). No DROP; no destructive
-- migration in this file. Rehearsal-only compensation lives in supabase/rehearsal/, ISOLATED
-- ENVIRONMENTS ONLY (never production).
--
-- Scope: model_versions (§8.1), model_runs (§8.2 with §8.3-§8.5 folded per ADR-005 one-row
-- JSONB mapping), run_events (§8.8). No app service/API/UI changes. No formula/source data
-- is stored. All timestamps UTC (timestamptz). Owner-scoped RLS. Anonymous denied. Writes
-- occur only through service-role SECURITY DEFINER RPCs. The application server derives
-- user_id from its verified session; browsers cannot submit user_id/version/hash/time or
-- fabricated evidence directly. Admin cross-owner reads require an allowlisted purpose code
-- and atomically append an audit event to run_events.
--
-- Retention (declarative metadata; enforcement is a later scheduled task, NOT automatic here):
--   * model_runs + run_events + hash evidence: 365 days from created_at.
--   * idempotency_key uniqueness window: 30 days from created_at (uniqueness holds forever;
--     30 days is the produce-side reuse window documented for clients).
--   * No automatic deletion is scheduled by this migration. See retention comments below.


-- ─────────────────────────────────────────────────────────────────────────────
-- 1. model_versions (§8.1) — released version registry mirror of releases.json.
--    Metadata only. No executable source (formulas live in lib/engine, not the DB).
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists model_versions (
  id                      uuid primary key default gen_random_uuid(),
  model_id                text not null,
  version                 text not null,
  environment             text not null default 'production',
  status                  text not null default 'active'
                            check (status in ('draft','active','retired','blocked')),
  input_schema_version    text not null,
  output_schema_version   text not null,
  definition_manifest     jsonb not null default '{}'::jsonb,
  definition_hash         text,
  engine_artifact_digest  text not null,
  shared_engine_digest    text,
  source_commit_sha       text not null,
  released_at             timestamptz not null default now(),
  released_by             uuid references auth.users(id),
  supersedes_id           uuid references model_versions(id),
  changelog               text not null default ''
);

-- SemVer uniqueness per model.
create unique index if not exists model_versions_model_version_uidx
  on model_versions (model_id, version);

-- One active version per (model_id, environment).
create unique index if not exists model_versions_one_active_uidx
  on model_versions (model_id, environment) where status = 'active';

-- 40-char git SHA. Digest formats accept explicit sha256:hex or bare 64-hex.
alter table model_versions drop constraint if exists model_versions_source_commit_sha_check;
alter table model_versions add constraint model_versions_source_commit_sha_check
  check (source_commit_sha ~ '^[0-9a-f]{40}$');

alter table model_versions drop constraint if exists model_versions_engine_artifact_digest_check;
alter table model_versions add constraint model_versions_engine_artifact_digest_check
  check (engine_artifact_digest ~ '^(sha256:)?[0-9a-f]{64}$');

alter table model_versions drop constraint if exists model_versions_shared_engine_digest_check;
alter table model_versions add constraint model_versions_shared_engine_digest_check
  check (shared_engine_digest is null or shared_engine_digest ~ '^(sha256:)?[0-9a-f]{64}$');

alter table model_versions drop constraint if exists model_versions_definition_hash_check;
alter table model_versions add constraint model_versions_definition_hash_check
  check (definition_hash is null or definition_hash ~ '^(sha256:)?[0-9a-f]{64}$');

alter table model_versions drop constraint if exists model_versions_semver_check;
alter table model_versions add constraint model_versions_semver_check
  check (version ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$');

-- Released identity/hash immutability: once created, released identity/hash columns freeze
-- (spec §8.1 "prevent mutation of released identity/hash fields"). Only status/changelog
-- and supersedes_id may change post-release (retire/block/link successor).
create or replace function model_versions_freeze_release() returns trigger language plpgsql as $$
begin
  if new.id                     is distinct from old.id                     then raise exception 'model_versions.id is immutable'; end if;
  if new.model_id               is distinct from old.model_id               then raise exception 'model_versions.model_id is immutable'; end if;
  if new.version                is distinct from old.version                then raise exception 'model_versions.version is immutable'; end if;
  if new.environment            is distinct from old.environment            then raise exception 'model_versions.environment is immutable'; end if;
  if new.input_schema_version   is distinct from old.input_schema_version   then raise exception 'model_versions.input_schema_version is immutable'; end if;
  if new.output_schema_version  is distinct from old.output_schema_version  then raise exception 'model_versions.output_schema_version is immutable'; end if;
  if new.definition_hash        is distinct from old.definition_hash        then raise exception 'model_versions.definition_hash is immutable'; end if;
  if new.engine_artifact_digest is distinct from old.engine_artifact_digest then raise exception 'model_versions.engine_artifact_digest is immutable'; end if;
  if new.shared_engine_digest   is distinct from old.shared_engine_digest   then raise exception 'model_versions.shared_engine_digest is immutable'; end if;
  if new.source_commit_sha      is distinct from old.source_commit_sha      then raise exception 'model_versions.source_commit_sha is immutable'; end if;
  if new.released_at            is distinct from old.released_at            then raise exception 'model_versions.released_at is immutable'; end if;
  if new.released_by            is distinct from old.released_by            then raise exception 'model_versions.released_by is immutable'; end if;
  if new.definition_manifest::text is distinct from old.definition_manifest::text then
    raise exception 'model_versions.definition_manifest is immutable';
  end if;
  return new;
end $$;
drop trigger if exists model_versions_freeze_release_trg on model_versions;
create trigger model_versions_freeze_release_trg before update on model_versions
  for each row execute function model_versions_freeze_release();


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. model_runs (§8.2, with §8.3 inputs / §8.4 outputs / §8.5 config folded per ADR-005).
--    One row per run; one transactional insert at completion via the RPC below.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists model_runs (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users(id) on delete cascade,
  model_id                 text not null,
  model_version_id         uuid not null references model_versions(id) on delete restrict,
  status                   text not null default 'pending'
                             check (status in ('pending','running','succeeded','failed')),
  idempotency_key          text not null,
  request_hash             text,
  input_hash               text,
  output_hash              text,
  config_hash              text,
  snapshot_set_hash        text,
  provenance_hash          text,
  execution_manifest_hash  text,
  replay_of_run_id         uuid references model_runs(id),
  replay_result            text not null default 'not_requested'
                             check (replay_result in ('not_requested','identical','drifted','unavailable')),
  provenance_status        text not null default 'not_applicable'
                             check (provenance_status in ('complete','partial','not_applicable')),
  runtime_manifest         jsonb not null default '{}'::jsonb,
  -- §8.3 folded — one row per run (ADR-005).
  submitted_input          jsonb,
  effective_input          jsonb,
  defaults_applied         jsonb,
  input_schema_version     text,
  -- §8.4 folded.
  result                   jsonb,
  result_display_summary   jsonb,
  output_schema_version    text,
  -- §8.5 folded — calculation-affecting effective configuration only. No secrets.
  effective_config         jsonb not null default '{}'::jsonb,
  -- §8.2 typed failure fields.
  error_code               text,
  error_stage              text,
  safe_error_message       text,
  -- Lifecycle timestamps.
  created_at               timestamptz not null default now(),
  started_at               timestamptz,
  completed_at             timestamptz
);

-- Idempotency scope: (user_id, model_id, idempotency_key) — never crosses users, never
-- crosses models (spec §10 "never reused across users"; spec §8.2 "unique per (user_id, model_id)").
create unique index if not exists model_runs_idem_uidx
  on model_runs (user_id, model_id, idempotency_key);

-- Owner-scoped stable cursor for listing (spec §11 GET /api/runs?cursor=…).
create index if not exists model_runs_owner_cursor_idx
  on model_runs (user_id, created_at desc, id desc);

-- Version-scoped analytics cursor.
create index if not exists model_runs_version_cursor_idx
  on model_runs (model_version_id, created_at desc, id desc);

-- Hash format checks (either sha256:hex or bare 64-hex; nullable until succeeded).
do $do$
declare
  h text;
begin
  for h in select unnest(array['request_hash','input_hash','output_hash','config_hash',
                               'snapshot_set_hash','provenance_hash','execution_manifest_hash']) loop
    execute format($f$
      alter table model_runs drop constraint if exists model_runs_%1$s_check;
      alter table model_runs add constraint model_runs_%1$s_check
        check (%1$s is null or %1$s ~ '^(sha256:)?[0-9a-f]{64}$');
    $f$, h);
  end loop;
end $do$;

-- Idempotency key shape: non-empty, printable-ASCII, <= 128 chars. High-entropy is a
-- client-side contract; DB enforces only shape/length.
alter table model_runs drop constraint if exists model_runs_idempotency_key_check;
alter table model_runs add constraint model_runs_idempotency_key_check
  check (idempotency_key ~ '^[A-Za-z0-9._:\-]{8,128}$');

-- Succeeded → result/output_hash/output_schema_version must be present; failed → error_code.
alter table model_runs drop constraint if exists model_runs_terminal_shape_check;
alter table model_runs add constraint model_runs_terminal_shape_check check (
  (status <> 'succeeded' or (
    request_hash is not null
    and input_hash is not null
    and output_hash is not null
    and config_hash is not null
    and snapshot_set_hash is not null
    and provenance_hash is not null
    and execution_manifest_hash is not null
    and submitted_input is not null
    and effective_input is not null
    and defaults_applied is not null
    and input_schema_version is not null
    and result is not null
    and output_schema_version is not null
  ))
  and (status <> 'failed' or (error_code is not null))
);

-- Valid lifecycle + succeeded-immutability trigger:
--   * Status may transition only pending → running → succeeded|failed (append-only lifecycle).
--   * Once status=succeeded, result / result_display_summary / output_hash /
--     execution_manifest_hash / snapshot_set_hash / provenance_hash / input_hash /
--     config_hash / request_hash freeze (§8.4 "outputs are immutable"; ADR-005 column-freeze).
--   * user_id / model_id / model_version_id / idempotency_key / created_at freeze at insert.
create or replace function model_runs_guard() returns trigger language plpgsql as $$
declare
  v_prev text := old.status;
  v_next text := new.status;
begin
  -- Freeze identity/scope columns for the row's lifetime.
  if new.id               is distinct from old.id               then raise exception 'model_runs.id is immutable'; end if;
  if new.user_id          is distinct from old.user_id          then raise exception 'model_runs.user_id is immutable'; end if;
  if new.model_id         is distinct from old.model_id         then raise exception 'model_runs.model_id is immutable'; end if;
  if new.model_version_id is distinct from old.model_version_id then raise exception 'model_runs.model_version_id is immutable'; end if;
  if new.idempotency_key  is distinct from old.idempotency_key  then raise exception 'model_runs.idempotency_key is immutable'; end if;
  if new.created_at       is distinct from old.created_at       then raise exception 'model_runs.created_at is immutable'; end if;

  -- Valid lifecycle transitions.
  if v_prev = v_next then
    -- no-op status; other column changes below.
    null;
  elsif v_prev = 'pending'   and v_next in ('running','succeeded','failed') then null;
  elsif v_prev = 'running'   and v_next in ('succeeded','failed')           then null;
  else
    raise exception 'model_runs invalid status transition: % -> %', v_prev, v_next;
  end if;

  -- Both terminal outcomes are evidence. Nothing on a terminal row may be rewritten;
  -- a correction creates a new run/version instead.
  if v_prev in ('succeeded','failed') and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'model_runs terminal run rows are immutable';
  end if;

  return new;
end $$;
drop trigger if exists model_runs_guard_trg on model_runs;
create trigger model_runs_guard_trg before update on model_runs
  for each row execute function model_runs_guard();


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. run_events (§8.8) — append-only lifecycle + admin-read audit trail.
--    Written only by RPCs below; UPDATE/DELETE forbidden by trigger.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists run_events (
  id                  uuid primary key default gen_random_uuid(),
  run_id              uuid references model_runs(id) on delete cascade,
  model_version_id    uuid references model_versions(id) on delete set null,
  user_id             uuid references auth.users(id) on delete set null, -- run owner (denormalized for RLS)
  actor_type          text not null check (actor_type in ('system','user','admin','service')),
  actor_id            uuid references auth.users(id),
  event_type          text not null,
  purpose_code        text,
  correlation_id      text,
  detail              jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now()
);

-- Owner-scoped cursor for the caller's own events; separate cursor for admin audit sweep.
create index if not exists run_events_run_cursor_idx  on run_events (run_id, created_at, id);
create index if not exists run_events_user_cursor_idx on run_events (user_id, created_at, id);
create index if not exists run_events_actor_idx       on run_events (actor_id, created_at);

-- Append-only enforcement (aligns with 0006 admin_audit_events pattern).
create or replace function run_events_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'run_events is append-only';
end $$;
drop trigger if exists run_events_append_only_trg on run_events;
create trigger run_events_append_only_trg before update or delete on run_events
  for each row execute function run_events_append_only();


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. RLS — owners read own rows/events only; anonymous denied; cross-owner denied.
--    All writes flow through SECURITY DEFINER RPCs (below), which bypass RLS but
--    validate auth.uid() themselves and forbid caller-supplied user_id/version/hash/time.
-- ─────────────────────────────────────────────────────────────────────────────
alter table model_versions enable row level security;
alter table model_runs     enable row level security;
alter table run_events     enable row level security;

-- model_versions metadata is world-readable to authenticated users only (spec ADR-005:
-- "model_versions world-readable metadata"; anonymous still denied by requiring the
-- 'authenticated' role). Writes: no policy ⇒ service_role only (release step, out of scope).
drop policy if exists model_versions_read on model_versions;
create policy model_versions_read on model_versions
  for select using (auth.role() = 'authenticated');

-- Owners read only their own runs; admins have NO direct read policy — cross-owner
-- inspection must go through the audited SECURITY DEFINER RPC.
drop policy if exists model_runs_self_read on model_runs;
create policy model_runs_self_read on model_runs
  for select using (user_id = auth.uid());

-- Owners read only events for runs they own (denormalized user_id keeps RLS index-friendly).
drop policy if exists run_events_self_read on run_events;
create policy run_events_self_read on run_events
  for select using (user_id = auth.uid());

-- PostgREST commonly grants table verbs at the schema level. Make the mutation boundary
-- explicit even though RLS has no write policies: browsers cannot write evidence tables.
revoke insert, update, delete on model_versions from anon, authenticated;
revoke insert, update, delete on model_runs     from anon, authenticated;
revoke insert, update, delete on run_events     from anon, authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Atomic write RPC — record_model_run.
--    * SECURITY DEFINER, callable only by service_role. The server passes the user id
--      it derived from requireUser(); browser roles have no EXECUTE grant.
--    * Never trusts caller-supplied user_id/version/timestamp:
--        - resolves model_version_id server-side by (model_id, status='active',
--          environment='production'). Callers pass only model_id.
--        - `created_at` = now(); `completed_at` = now() at insert.
--        - hash inputs are supplied by the trusted server compute path
--          (edge route runs canonicalization/hashing before invoking this RPC).
--    * Idempotent on (user_id, model_id, idempotency_key): a re-submission returns
--      the original row unchanged. This is the atomic write path — no partial state.
--    * Appends a `run.created` event in the same transaction (or `run.succeeded`
--      / `run.failed` on the terminal insert path).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function record_model_run(
  p_user_id                 uuid,
  p_model_id                text,
  p_idempotency_key         text,
  p_status                  text,
  p_submitted_input         jsonb,
  p_effective_input         jsonb,
  p_defaults_applied        jsonb,
  p_effective_config        jsonb,
  p_request_hash            text,
  p_input_hash              text,
  p_output_hash             text,
  p_config_hash             text,
  p_snapshot_set_hash       text,
  p_provenance_hash         text,
  p_execution_manifest_hash text,
  p_result                  jsonb,
  p_result_display_summary  jsonb,
  p_input_schema_version    text,
  p_output_schema_version   text,
  p_runtime_manifest        jsonb,
  p_replay_of_run_id        uuid,
  p_replay_result           text,
  p_provenance_status       text,
  p_error_code              text,
  p_error_stage             text,
  p_safe_error_message      text,
  p_correlation_id          text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_ver_id uuid;
  v_run_id uuid;
  v_event  text;
  v_existing_request_hash text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'record_model_run requires service_role' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and status = 'active'
  ) then
    raise exception 'record_model_run requires an active server-derived owner' using errcode = '22023';
  end if;
  if p_status not in ('succeeded','failed') then
    raise exception 'record_model_run: p_status must be succeeded|failed (this RPC is a single-shot terminal write)';
  end if;

  -- Server-side version resolution — caller never chooses the version.
  select id into v_ver_id
    from public.model_versions
   where model_id = p_model_id
     and status = 'active'
     and environment = 'production'
   limit 1;
  if v_ver_id is null then
    raise exception 'record_model_run: no active production version for model_id=%', p_model_id
      using errcode = '22023';
  end if;

  -- Fast idempotent path. Reusing a key for another canonical request is never allowed.
  select id, request_hash into v_run_id, v_existing_request_hash from public.model_runs
   where user_id = p_user_id and model_id = p_model_id and idempotency_key = p_idempotency_key;
  if v_run_id is not null then
    if v_existing_request_hash is distinct from p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: key already belongs to another request' using errcode = '23505';
    end if;
    return v_run_id;
  end if;

  if p_replay_of_run_id is not null and not exists (
    select 1 from public.model_runs
     where id = p_replay_of_run_id and user_id = p_user_id and model_id = p_model_id
  ) then
    raise exception 'record_model_run: replay_of_run_id does not belong to the requested owner/model'
      using errcode = '42501';
  end if;

  v_run_id := null;
  insert into public.model_runs (
    user_id, model_id, model_version_id, status, idempotency_key,
    request_hash, input_hash, output_hash, config_hash,
    snapshot_set_hash, provenance_hash, execution_manifest_hash,
    replay_of_run_id, replay_result, provenance_status,
    runtime_manifest,
    submitted_input, effective_input, defaults_applied, input_schema_version,
    result, result_display_summary, output_schema_version,
    effective_config,
    error_code, error_stage, safe_error_message,
    created_at, started_at, completed_at
  ) values (
    p_user_id, p_model_id, v_ver_id, p_status, p_idempotency_key,
    p_request_hash, p_input_hash, p_output_hash, p_config_hash,
    p_snapshot_set_hash, p_provenance_hash, p_execution_manifest_hash,
    p_replay_of_run_id,
    coalesce(p_replay_result,'not_requested'),
    coalesce(p_provenance_status,'not_applicable'),
    coalesce(p_runtime_manifest, '{}'::jsonb),
    p_submitted_input, p_effective_input, p_defaults_applied, p_input_schema_version,
    p_result, p_result_display_summary, p_output_schema_version,
    coalesce(p_effective_config, '{}'::jsonb),
    p_error_code, p_error_stage, p_safe_error_message,
    now(), now(), now()
  )
  on conflict (user_id, model_id, idempotency_key) do nothing
  returning id into v_run_id;

  -- Concurrency-safe retry: another transaction may have inserted the scoped key while
  -- this request computed. PostgreSQL waits for that row, then this statement sees it.
  if v_run_id is null then
    select id, request_hash into v_run_id, v_existing_request_hash from public.model_runs
     where user_id = p_user_id and model_id = p_model_id and idempotency_key = p_idempotency_key;
    if v_run_id is null then
      raise exception 'record_model_run: idempotency row unavailable after conflict';
    end if;
    if v_existing_request_hash is distinct from p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: key already belongs to another request' using errcode = '23505';
    end if;
    return v_run_id;
  end if;

  v_event := case when p_status = 'succeeded' then 'run.succeeded' else 'run.failed' end;
  insert into public.run_events (run_id, model_version_id, user_id, actor_type, actor_id, event_type, correlation_id, detail)
    values (v_run_id, v_ver_id, p_user_id, 'user', p_user_id, v_event, p_correlation_id,
            jsonb_build_object('model_id', p_model_id));

  return v_run_id;
end $$;

revoke execute on function record_model_run(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  from public;
revoke execute on function record_model_run(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  from anon, authenticated;
grant execute on function record_model_run(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  to service_role;


-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Admin cross-owner read RPC — admin_read_run.
--    * SECURITY DEFINER; requires role='admin' on the caller's profile.
--    * Requires a NON-EMPTY, allowlisted purpose_code (spec §10: "Admin may inspect all
--      Owner product data … every read is purpose-labeled and audited").
--    * Atomically appends a run_events row of type 'admin.run_read'.
--    * Owner-to-owner reads remain denied (no such RPC exists).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function admin_read_run(
  p_actor_user_id uuid,
  p_run_id uuid,
  p_purpose_code text,
  p_correlation_id text default null
)
returns public.model_runs language plpgsql security definer set search_path = '' as $$
declare
  v_row  public.model_runs;
  v_role text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'admin_read_run requires service_role' using errcode = '42501';
  end if;
  select role into v_role from public.profiles where id = p_actor_user_id and status = 'active';
  if v_role is distinct from 'admin' then
    raise exception 'admin_read_run: caller is not admin' using errcode = '42501';
  end if;
  if p_purpose_code is null or length(btrim(p_purpose_code)) = 0 then
    raise exception 'admin_read_run: purpose_code required' using errcode = '22023';
  end if;
  -- Allowlist: reuse the internal-beta owner-inspection classes (RA-3 vocabulary).
  if p_purpose_code not in (
    'owner_data_inspection',
    'incident_response',
    'compliance_review',
    'reproducibility_audit',
    'support_investigation'
  ) then
    raise exception 'admin_read_run: purpose_code % not in allowlist', p_purpose_code
      using errcode = '22023';
  end if;

  select * into v_row from public.model_runs where id = p_run_id;
  if not found then
    raise exception 'admin_read_run: run % not found', p_run_id using errcode = 'P0002';
  end if;

  insert into public.run_events (run_id, model_version_id, user_id, actor_type, actor_id,
                          event_type, purpose_code, correlation_id, detail)
    values (v_row.id, v_row.model_version_id, v_row.user_id, 'admin', p_actor_user_id,
            'admin.run_read', p_purpose_code, p_correlation_id,
            jsonb_build_object('model_id', v_row.model_id));

  return v_row;
end $$;

revoke execute on function admin_read_run(uuid, uuid, text, text) from public;
revoke execute on function admin_read_run(uuid, uuid, text, text) from anon, authenticated;
grant   execute on function admin_read_run(uuid, uuid, text, text) to service_role;


-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Seed the five active releases from lib/engine/releases.json (source of truth).
--    Metadata only — verificationMaturity + digests + commit + schema versions. No formula
--    text, no defaults, no source. Idempotent on (model_id, version).
-- ─────────────────────────────────────────────────────────────────────────────
insert into model_versions (
  model_id, version, environment, status,
  input_schema_version, output_schema_version,
  engine_artifact_digest, shared_engine_digest, source_commit_sha,
  released_at, changelog, definition_manifest
) values
  ('blth-dcf', '1.0.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-07-12T00:00:00Z',
   'Initial versioned release (PROVISIONAL value — pending owner B1). Excel-golden revenue engine (±5% vs v6.38.xlsx); DCF valuation outputs invariant-only.',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 3, 'characterization', 0, 'invariant_only', 5, 'uncovered', 3),
     'schema', 'osbornmodel.releases.v1'
   )),
  ('msm', '0.9.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:000dfcdb781c9551631ebceda75587b86d59286ed20e71677f81182443395a50',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-07-12T00:00:00Z',
   'Initial versioned release (PROVISIONAL value — pending owner B1). Cost scalars Excel-verified; headline return metrics characterization-only (diverge up to ~29% from spec targets).',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 4, 'characterization', 5, 'invariant_only', 0, 'uncovered', 4),
     'schema', 'osbornmodel.releases.v1'
   )),
  ('dc-idc', '0.9.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:0fe3e68bad8754338447842598d527f23f765385f21ce7e207e8a6cf7081988a',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-07-12T00:00:00Z',
   'Initial versioned release (PROVISIONAL value — pending owner B1). No Excel golden truth; invariants + calibrated baseline only.',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 0, 'invariant_only', 9, 'uncovered', 2),
     'schema', 'osbornmodel.releases.v1'
   )),
  ('logistics-dev-core', '0.9.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:4d02dcff52dfb992d1349d63d7db46cf3a2a2d18614197b9cc067fb66a4e02d7',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-07-12T00:00:00Z',
   'Initial versioned release (PROVISIONAL value — pending owner B1). total_dev_cost Excel-replicated; stab_yoc rent driver reverse-calibrated → characterization; documented directional deviation on op-partner post-promote MOIC.',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 1, 'characterization', 1, 'invariant_only', 5, 'uncovered', 5),
     'schema', 'osbornmodel.releases.v1'
   )),
  ('income-hold', '0.9.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:29fb3b303d8da18d715a5f55e21765c67a691849ebc44452fc77320fb72d85d4',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-07-12T00:00:00Z',
   'Initial versioned release (PROVISIONAL value — pending owner B1). Activated at 0.9.0 on a characterization suite (NOT Excel-verified, ADR-004) covering all 10 outputs.',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 10, 'invariant_only', 0, 'uncovered', 0),
     'schema', 'osbornmodel.releases.v1'
   ))
on conflict (model_id, version) do nothing;


-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Retention policy metadata (comments only — no scheduled deletion).
--    Enforcement is delegated to a future ops job. This migration guarantees the
--    schema shape; it does NOT delete data automatically.
-- ─────────────────────────────────────────────────────────────────────────────
comment on table model_versions is
  'Released model version registry (spec §8.1). Retention: indefinite (release history is the immutable store). No automatic deletion.';
comment on table model_runs is
  'Reproducible run records (spec §8.2-§8.5, ADR-005 one-row JSONB fold). Retention: 365 days from created_at for run/artifact evidence. NO automatic deletion by this migration — ops job responsibility.';
comment on table run_events is
  'Append-only lifecycle + admin-read audit events (spec §8.8). Retention: 365 days from created_at. NO automatic deletion by this migration.';
comment on column model_runs.idempotency_key is
  'Client-supplied idempotency key. Uniqueness scope: (user_id, model_id, idempotency_key). Client reuse window: 30 days from created_at (uniqueness itself is indefinite).';
comment on column model_runs.effective_config is
  'Calculation-affecting effective configuration only (spec §8.5). Secrets are prohibited; a secret that affects deterministic output must be represented by a non-secret version identifier or digest.';
comment on column model_runs.submitted_input is
  'Raw user intent (spec §8.3). Secrets, session identifiers, and unrelated request metadata are prohibited (application-layer contract; DB stores whatever the RPC receives).';
comment on function record_model_run(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text) is
  'Service-role-only atomic terminal-write RPC for model runs. The application server supplies the owner derived from its verified session; the database resolves model_version_id and timestamps. Browser roles cannot execute it.';
comment on function admin_read_run(uuid, uuid, text, text) is
  'Service-role-only admin cross-owner read. Requires an active actor with role=admin plus non-empty allowlisted purpose_code. Atomically appends a run_events audit row.';
