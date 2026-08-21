-- 0015_buffett_workflow_runs.sql — durable owner-scoped persistence for the
-- accepted investment.buffett-system-flow core (WP-2B persistence slice).
--
-- Additive + idempotent. No DROP; migrations 0001-0014 are untouched.
--
-- Scope: workflow_runs + workflow_transitions tables, owner-scoped RLS
-- (authenticated may SELECT own rows only; browsers can never write — writes go
-- exclusively through the two service-role SECURITY DEFINER RPCs below).
--
-- Invariants enforced at this layer:
--   * workflow_id / skill_id are fixed constants (CHECK) — only the accepted
--     Buffett core can be persisted here.
--   * revision is a nonnegative integer on both tables (CHECK).
--   * unique (user_id, workflow_id, idempotency_key) makes create idempotency
--     race-safe; unique (run_id, idempotency_key) and (run_id, revision) make
--     transition idempotency and CAS race-safe.
--   * state/run identity + revision consistency is verified as an RPC
--     postcondition ('0015 postcondition guard') on every write.


-- ─────────────────────────────────────────────────────────────────────────────
-- 1. workflow_runs — one row per run; full immutable-audit state JSONB + CAS
--    revision counter. Timestamps UTC (timestamptz), server-assigned.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists workflow_runs (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.profiles(id) on delete cascade,
  workflow_id          text not null default 'buffett-system-flow'
                         check (workflow_id = 'buffett-system-flow'),
  skill_id             text not null default 'investment.buffett-system-flow'
                         check (skill_id = 'investment.buffett-system-flow'),
  version_tuple        jsonb not null,
  input_schema_version text not null,
  idempotency_key      text not null,
  request_hash         text not null,
  state                jsonb not null,
  revision             bigint not null default 0 check (revision >= 0),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, workflow_id, idempotency_key)
);

create index if not exists workflow_runs_owner_idx on workflow_runs (user_id, created_at desc);

alter table workflow_runs enable row level security;

-- Owner-scoped read only. No insert/update/delete policy exists on purpose:
-- authenticated/anon are denied every mutation; writes happen only via the
-- service-role SECURITY DEFINER RPCs in section 3.
drop policy if exists workflow_runs_owner_read on workflow_runs;
create policy workflow_runs_owner_read on workflow_runs
  for select using (auth.uid() = user_id);

revoke insert, update, delete on public.workflow_runs from anon, authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. workflow_transitions — append-only audit of committed transitions.
--    unique (run_id, idempotency_key) gives transition dedupe;
--    unique (run_id, revision) gives single-writer-per-revision CAS.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists workflow_transitions (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid not null references public.workflow_runs(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  revision        bigint not null check (revision >= 0),
  idempotency_key text not null,
  payload_hash    text not null,
  action          jsonb not null,
  resulting_state jsonb not null,
  created_at      timestamptz not null default now(),
  unique (run_id, idempotency_key),
  unique (run_id, revision)
);

create index if not exists workflow_transitions_run_idx on workflow_transitions (run_id, revision);

alter table workflow_transitions enable row level security;

drop policy if exists workflow_transitions_owner_read on workflow_transitions;
create policy workflow_transitions_owner_read on workflow_transitions
  for select using (auth.uid() = user_id);

revoke insert, update, delete on public.workflow_transitions from anon, authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3a. create_buffett_workflow_run — service-role-only atomic create.
--     * Checks an ACTIVE server-derived owner (the application server derives
--       user_id from its verified session; browsers hold no EXECUTE grant).
--     * Idempotency BEFORE insert: same (owner, workflow, key) with the same
--       canonical request hash returns the existing run id; a different hash
--       raises IDEMPOTENCY_CONFLICT (23505) — never silently aliases.
--     * on conflict do nothing + post-conflict re-select is race-safe.
--     * Postconditions: state.runId = id, state.revision = 0.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function create_buffett_workflow_run(
  p_user_id             uuid,
  p_run_id              uuid,
  p_idempotency_key     text,
  p_request_hash        text,
  p_input_schema_version text,
  p_version_tuple       jsonb,
  p_state               jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_run_id          uuid;
  v_existing_hash   text;
  v_workflow_id     text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'create_buffett_workflow_run requires service_role' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and status = 'active'
  ) then
    raise exception 'create_buffett_workflow_run requires an active server-derived owner'
      using errcode = '22023';
  end if;
  if p_run_id is null then
    raise exception 'create_buffett_workflow_run: p_run_id is required' using errcode = '22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key = '' then
    raise exception 'create_buffett_workflow_run: p_idempotency_key is required' using errcode = '22023';
  end if;

  -- Fixed workflow identity constants — only the accepted Buffett core persists here.
  v_workflow_id := 'buffett-system-flow';
  if p_state ->> 'runId' is distinct from p_run_id::text then
    raise exception '0015 postcondition guard: state.runId must equal run id' using errcode = '22023';
  end if;
  if coalesce((p_state ->> 'revision')::bigint, -1) <> 0 then
    raise exception '0015 postcondition guard: created state revision must be 0' using errcode = '22023';
  end if;

  -- Fast idempotent path: same key + same canonical request hash returns the
  -- existing run; a different hash is a hard conflict.
  select id, request_hash into v_run_id, v_existing_hash from public.workflow_runs
   where user_id = p_user_id and workflow_id = v_workflow_id and idempotency_key = p_idempotency_key;
  if v_run_id is not null then
    if v_existing_hash is distinct from p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: create key already belongs to another request'
        using errcode = '23505';
    end if;
    return v_run_id;
  end if;

  insert into public.workflow_runs (
    id, user_id, workflow_id, skill_id, version_tuple, input_schema_version,
    idempotency_key, request_hash, state, revision, created_at, updated_at
  ) values (
    p_run_id, p_user_id, v_workflow_id, 'investment.buffett-system-flow',
    p_version_tuple, p_input_schema_version,
    p_idempotency_key, p_request_hash, p_state, 0, now(), now()
  )
  on conflict (user_id, workflow_id, idempotency_key) do nothing
  returning id into v_run_id;

  -- Concurrency-safe retry: the losing racer re-selects the winner's row and
  -- must match the same canonical request hash.
  if v_run_id is null then
    select id, request_hash into v_run_id, v_existing_hash from public.workflow_runs
     where user_id = p_user_id and workflow_id = v_workflow_id and idempotency_key = p_idempotency_key;
    if v_run_id is null then
      raise exception 'create_buffett_workflow_run: idempotency row unavailable after conflict';
    end if;
    if v_existing_hash is distinct from p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: create key already belongs to another request'
        using errcode = '23505';
    end if;
    return v_run_id;
  end if;

  return v_run_id;
end $$;

revoke execute on function create_buffett_workflow_run(uuid, uuid, text, text, text, jsonb, jsonb) from public;
revoke execute on function create_buffett_workflow_run(uuid, uuid, text, text, text, jsonb, jsonb) from anon, authenticated;
grant execute on function create_buffett_workflow_run(uuid, uuid, text, text, text, jsonb, jsonb) to service_role;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3b. transition_buffett_workflow_run — service-role-only atomic CAS transition.
--     ORDERING (security- and race-critical):
--       1. service_role guard, active owner guard, nonnegative revisions;
--       2. resolve the same transition idempotency key FIRST and return the
--          stored result even when expectedRevision is stale; a different
--          payload hash under the same key raises IDEMPOTENCY_CONFLICT (23505)
--          — payload conflict takes precedence over revision conflict;
--       3. lock the OWNER-scoped run row FOR UPDATE (a run id from another
--          owner is indistinguishable from a missing run);
--       4. CAS: current revision must equal expectedRevision, else
--          WORKFLOW_REVISION_CONFLICT (40001);
--       5. nextRevision must equal expectedRevision + 1 and the resulting
--          state must carry the run id and nextRevision identity;
--       6. atomically update workflow_runs and append workflow_transitions;
--          postcondition guards verify both rows afterwards.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function transition_buffett_workflow_run(
  p_user_id          uuid,
  p_run_id           uuid,
  p_expected_revision bigint,
  p_next_revision     bigint,
  p_idempotency_key   text,
  p_payload_hash      text,
  p_action            jsonb,
  p_resulting_state   jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_current_revision bigint;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'transition_buffett_workflow_run requires service_role' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and status = 'active'
  ) then
    raise exception 'transition_buffett_workflow_run requires an active server-derived owner'
      using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_next_revision is null or p_next_revision < 0 then
    raise exception 'transition_buffett_workflow_run: revisions must be nonnegative' using errcode = '22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key = '' then
    raise exception 'transition_buffett_workflow_run: p_idempotency_key is required' using errcode = '22023';
  end if;

  -- (2) Idempotency resolution FIRST, before any lock or revision check.
  if exists (
    select 1 from public.workflow_transitions t
     join public.workflow_runs r on r.id = t.run_id
    where t.run_id = p_run_id
      and t.idempotency_key = p_idempotency_key
      and r.user_id = p_user_id
      and r.workflow_id = 'buffett-system-flow'
  ) then
    if not exists (
      select 1 from public.workflow_transitions t
       where t.run_id = p_run_id and t.idempotency_key = p_idempotency_key
         and t.payload_hash is not distinct from p_payload_hash
    ) then
      raise exception 'IDEMPOTENCY_CONFLICT: transition key already belongs to another payload'
        using errcode = '23505';
    end if;
    -- Exact replay: stored same-payload result is returned even with a stale
    -- expectedRevision. The service replays the core snapshot client-side.
    return p_run_id;
  end if;

  -- (3) Owner-scoped row lock. Cross-owner run ids fall through to NOT_FOUND —
  -- indistinguishable from a missing run (owner-only not-found semantics).
  select revision into v_current_revision from public.workflow_runs
   where id = p_run_id and user_id = p_user_id and workflow_id = 'buffett-system-flow'
   for update;
  if v_current_revision is null then
    raise exception 'WORKFLOW_RUN_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- (4) CAS on expected revision.
  if v_current_revision is distinct from p_expected_revision then
    raise exception 'WORKFLOW_REVISION_CONFLICT: expected %, current %', p_expected_revision, v_current_revision
      using errcode = '40001';
  end if;

  -- (5) Linear revision progression + state identity consistency.
  if p_next_revision <> p_expected_revision + 1 then
    raise exception '0015 postcondition guard: nextRevision must equal expectedRevision + 1'
      using errcode = '22023';
  end if;
  if p_resulting_state ->> 'runId' is distinct from p_run_id::text then
    raise exception '0015 postcondition guard: resulting state runId must equal run id'
      using errcode = '22023';
  end if;
  if coalesce((p_resulting_state ->> 'revision')::bigint, -1) <> p_next_revision then
    raise exception '0015 postcondition guard: resulting state revision must equal nextRevision'
      using errcode = '22023';
  end if;

  -- (6) Atomic update + append.
  update public.workflow_runs
     set state = p_resulting_state,
         revision = p_next_revision,
         updated_at = now()
   where id = p_run_id and user_id = p_user_id and revision = p_expected_revision;
  if not found then
    raise exception 'WORKFLOW_REVISION_CONFLICT: CAS update lost the race' using errcode = '40001';
  end if;

  insert into public.workflow_transitions (
    run_id, user_id, revision, idempotency_key, payload_hash, action, resulting_state, created_at
  ) values (
    p_run_id, p_user_id, p_next_revision, p_idempotency_key, p_payload_hash, p_action,
    p_resulting_state, now()
  )
  on conflict (run_id, idempotency_key) do nothing;

  if not exists (
    select 1 from public.workflow_transitions
     where run_id = p_run_id and revision = p_next_revision and idempotency_key = p_idempotency_key
  ) then
    raise exception '0015 postcondition guard: transition row missing after insert';
  end if;
  if not exists (
    select 1 from public.workflow_runs
     where id = p_run_id and user_id = p_user_id and revision = p_next_revision
       and state is not distinct from p_resulting_state
  ) then
    raise exception '0015 postcondition guard: run state/revision mismatch after transition';
  end if;

  return p_run_id;
end $$;

revoke execute on function transition_buffett_workflow_run(uuid, uuid, bigint, bigint, text, text, jsonb, jsonb) from public;
revoke execute on function transition_buffett_workflow_run(uuid, uuid, bigint, bigint, text, text, jsonb, jsonb) from anon, authenticated;
grant execute on function transition_buffett_workflow_run(uuid, uuid, bigint, bigint, text, text, jsonb, jsonb) to service_role;


comment on table workflow_runs is
  'Durable owner-scoped Buffett workflow runs. Owner reads via RLS; writes only through service_role RPCs.';
comment on table workflow_transitions is
  'Append-only transition audit for workflow_runs. Owner reads via RLS; writes only through service_role RPCs.';
comment on function create_buffett_workflow_run(uuid, uuid, text, text, text, jsonb, jsonb) is
  'Service-role-only atomic idempotent create for the accepted Buffett core.';
comment on function transition_buffett_workflow_run(uuid, uuid, bigint, bigint, text, text, jsonb, jsonb) is
  'Service-role-only atomic CAS transition: idempotency-key resolution first, then FOR UPDATE lock, revision CAS, atomic state update + transition append.';
