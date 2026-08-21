-- 0016_buffett_model_run_handoff.sql — durable Buffett workflow-to-model
-- child-run handoff (WP-2E handoff slice).
--
-- Additive + idempotent. No DROP; migrations 0001-0015 are untouched
-- (byte-locked). No browser/service-role write path is added: writes to
-- model_runs keep flowing exclusively through the existing service-role RPCs
-- (record_model_run / record_model_replay); this migration only adds two
-- derived, nullable columns and a validating BEFORE trigger.
--
-- Design: the huge record_model_run RPC is NOT replaced. Linkage is carried
-- in the run's existing context JSONB under two reserved keys
-- (parentWorkflowRunId / workflowChildRunId) and derived into the new columns
-- by a security-invoker trigger. Rows whose context carries neither key keep
-- both columns NULL — legacy runs and replays behave exactly as before.
--
-- Invariants (fail-closed, one generic error for every violation):
--   * The derived columns are never caller-controlled. On INSERT they are
--     only accepted when they exactly equal the derivation (with reserved
--     keys) — any nonnull value without keys, or a mismatching value, is a
--     forged write and is rejected, not silently erased.
--   * On UPDATE the existing link is immutable: no direct change to the
--     derived columns (including clearing both), no unlink, no reparent, no
--     child-swap. v1 has no internal migration path that legitimately
--     rewrites a link; re-derivation must reproduce the exact stored link.
--     Updates of columns outside the trigger's column list do not fire the
--     trigger at all and cannot touch the link.
--
-- model_runs.parent_run_id (0010, model-to-model nesting) semantics are
-- untouched: a handoff-linked row must have parent_run_id NULL, and workflow
-- linkage lives only in the two new columns.


-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Derived linkage columns (nullable, owner-scoped via workflow_runs FK).
--    ON DELETE SET NULL: deleting the workflow run orphans nothing; the model
--    run and its evidence remain readable.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.model_runs
  add column if not exists parent_workflow_run_id uuid
    references public.workflow_runs(id) on delete set null;
alter table public.model_runs
  add column if not exists workflow_child_run_id uuid;

comment on column public.model_runs.parent_workflow_run_id is
  'Derived by trigger model_run_workflow_handoff_trg from context->>''parentWorkflowRunId''; owner-scoped FK to the Buffett workflow run that spawned this model run; NULL for legacy/unlinked rows; set NULL when the workflow run is deleted. Distinct from parent_run_id (0010 model-to-model nesting). Caller writes are rejected unless they exactly equal the derivation; immutable after INSERT.';
comment on column public.model_runs.workflow_child_run_id is
  'Derived by trigger model_run_workflow_handoff_trg from context->>''workflowChildRunId''; must match a childRuns[] entry of the linked workflow run with the same skill_id and a non-failed status; NULL for legacy/unlinked rows. Caller writes are rejected unless they exactly equal the derivation; immutable after INSERT.';

create index if not exists model_runs_parent_workflow_run_id_idx
  on public.model_runs (parent_workflow_run_id)
  where parent_workflow_run_id is not null;
create index if not exists model_runs_workflow_child_run_id_idx
  on public.model_runs (workflow_child_run_id)
  where workflow_child_run_id is not null;


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Deriving + validating trigger function.
--
--    SECURITY INVOKER with empty search_path: the function grants no privilege
--    escalation surface (no EXECUTE granted to public/anon/authenticated; it
--    only ever runs as the role performing the INSERT/UPDATE on model_runs,
--    which is service-role-only). All failure paths raise the SAME generic
--    message/errcode — cross-owner probing, missing workflow runs, mismatched
--    workflow/child/skill, forged derived-column writes and unlink/reparent
--    attempts are indistinguishable.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.model_run_workflow_handoff_derive()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  -- Every variable is explicitly initialized: no code path may depend on
  -- PL/pgSQL's implicit NULL initialization, and no branch can observe a
  -- value left over from a previous row's firing.
  v_parent_key text    := null;
  v_child_key  text    := null;
  v_parent_id  uuid    := null;
  v_child_id   uuid    := null;
  v_skill_id   text    := null;
  v_state      jsonb   := null;
begin
  v_parent_key := nullif(NEW.context ->> 'parentWorkflowRunId', '');
  v_child_key  := nullif(NEW.context ->> 'workflowChildRunId', '');

  if tg_op = 'UPDATE' then
    -- The derived columns are immutable to callers. Any direct change —
    -- reparent, child-swap, or clearing both — is rejected before any
    -- derivation runs, so an UPDATE can never forge or erase a link.
    if NEW.parent_workflow_run_id is distinct from OLD.parent_workflow_run_id
       or NEW.workflow_child_run_id is distinct from OLD.workflow_child_run_id then
      raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
    end if;
  end if;

  if v_parent_key is null and v_child_key is null then
    if tg_op = 'INSERT' then
      -- No reserved keys: without a derivation there is nothing a caller
      -- may legitimately supply. A nonnull derived column here is a forged
      -- write and is rejected (never silently nulled).
      if NEW.parent_workflow_run_id is not null
         or NEW.workflow_child_run_id is not null then
        raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
      end if;
      -- Replays inherit the linkage of the run they replay (and re-validate
      -- it below); everything else stays NULL — the legacy path.
      if NEW.replay_of_run_id is not null then
        -- record_model_replay (0009) does not carry the 0010 skill columns,
        -- so the inherited path validates against the original run's skill_id.
        -- Owner-scoped: a replay of another user's run inherits nothing.
        select r.parent_workflow_run_id, r.workflow_child_run_id, r.skill_id
          into v_parent_id, v_child_id, v_skill_id
        from public.model_runs r
        where r.id = NEW.replay_of_run_id
          and r.user_id = NEW.user_id;
      end if;
      if v_parent_id is null and v_child_id is null then
        return NEW;
      end if;
    else
      -- UPDATE without reserved keys: there is no derivation input. An
      -- unlinked row stays unlinked. A linked row whose keys were removed
      -- can no longer re-derive its stored immutable link — that is an
      -- unlink attempt and is rejected (v1 has no migration path that would
      -- legitimately clear or rewrite a link).
      if OLD.parent_workflow_run_id is null and OLD.workflow_child_run_id is null then
        return NEW;
      end if;
      raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
    end if;
  else
    -- All-or-nothing pair of canonical (lowercase) UUID strings.
    if v_parent_key is null or v_child_key is null
       or v_parent_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or v_child_key  !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
    end if;
    v_parent_id := v_parent_key::uuid;
    v_child_id  := v_child_key::uuid;
    v_skill_id  := NEW.skill_id;
  end if;

  -- Shared validation for the context-derived and replay-inherited paths.
  if NEW.runtime_kind is distinct from 'model' then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;
  if v_skill_id is null then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;
  -- Workflow linkage is a separate axis from 0010 model-to-model nesting.
  if NEW.parent_run_id is not null then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;

  -- Owner-scoped resolution of the accepted Buffett core only. A missing,
  -- cross-owner or wrong-workflow id is indistinguishable from unauthorized.
  select w.state into v_state
  from public.workflow_runs w
  where w.id = v_parent_id
    and w.user_id = NEW.user_id
    and w.workflow_id = 'buffett-system-flow'
    and w.skill_id = 'investment.buffett-system-flow';
  if not found then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;

  -- JSON type guards BEFORE any membership test or array iteration. Under
  -- PostgreSQL three-valued logic `not (v_state -> 'selectedSkillIds') ?
  -- v_skill_id` evaluates to NULL (not true) when the key is missing or JSON
  -- null, falling through the guard — and jsonb_array_elements on a
  -- non-array would raise a non-generic database error. IS DISTINCT FROM
  -- treats missing / JSON null / wrong type identically: all raise the same
  -- generic rejection. No coalesce-to-'[]' normalization may hide malformed
  -- state.
  if jsonb_typeof(v_state -> 'selectedSkillIds') is distinct from 'array'
     or jsonb_typeof(v_state -> 'childRuns') is distinct from 'array' then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;
  -- Fail-closed membership: coalesce the three-valued `?` result to a real
  -- boolean so NULL can never fall through the NOT.
  if not coalesce((v_state -> 'selectedSkillIds') ? v_skill_id, false) then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;
  -- Per-element JSON type guards BEFORE any textual `->>` comparison:
  -- PostgreSQL `->>` silently coerces JSON booleans/numbers to text, so a
  -- child object with a JSON boolean skillId true would compare equal to
  -- skill_id = 'true' and be accepted. Every childRuns element must be a
  -- JSON object whose childRunId / skillId / status are all JSON strings;
  -- scalar entries and missing/null/boolean/number/object/array fields fail
  -- closed with the same generic rejection (never a non-generic error from
  -- field access on a scalar), so no coercible malformed record can enter
  -- and exactly-one counting only sees structurally valid string matches.
  if exists (
      select 1
      from jsonb_array_elements(v_state -> 'childRuns') c
      where jsonb_typeof(c) is distinct from 'object'
         or jsonb_typeof(c -> 'childRunId') is distinct from 'string'
         or jsonb_typeof(c -> 'skillId') is distinct from 'string'
         or jsonb_typeof(c -> 'status') is distinct from 'string') then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;
  if (select count(*)
      from jsonb_array_elements(v_state -> 'childRuns') c
      where c ->> 'childRunId' = v_child_id::text) <> 1 then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;
  -- Exact nonnull string matches on childRunId / skillId, and an explicit
  -- allowed-status enum: `is distinct from 'failed'` would accept missing,
  -- null and unknown statuses, so only created/running/succeeded pass.
  if not exists (
      select 1
      from jsonb_array_elements(v_state -> 'childRuns') c
      where c ->> 'childRunId' = v_child_id::text
        and c ->> 'skillId' = v_skill_id
        and c ->> 'status' in ('created','running','succeeded')) then
    raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    -- Direct writes of the derived columns are only accepted when they agree
    -- with the derivation; any other value is rejected.
    if NEW.parent_workflow_run_id is not null
       and NEW.parent_workflow_run_id is distinct from v_parent_id then
      raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
    end if;
    if NEW.workflow_child_run_id is not null
       and NEW.workflow_child_run_id is distinct from v_child_id then
      raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
    end if;
  else
    -- UPDATE: the validated derivation must reproduce the stored immutable
    -- link exactly — a re-derivation that unlinks, reparents or swaps the
    -- child is rejected (no internal migration path exists in v1).
    if v_parent_id is distinct from OLD.parent_workflow_run_id
       or v_child_id is distinct from OLD.workflow_child_run_id then
      raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';
    end if;
  end if;

  NEW.parent_workflow_run_id := v_parent_id;
  NEW.workflow_child_run_id := v_child_id;
  return NEW;
end;
$$;

revoke all on function public.model_run_workflow_handoff_derive()
  from public, anon, authenticated;

-- Fires for service-role RPC inserts (record_model_run / record_model_replay)
-- and for any guarded UPDATE touching the inputs of the derivation or the
-- derived columns themselves. Columns outside this list (status, outputs,
-- timings, …) do not fire the trigger and cannot change the link. Replay
-- inserts re-derive (context keys) or inherit (no keys) the linkage, so
-- replayed model runs preserve a validated context-derived link.
drop trigger if exists model_run_workflow_handoff_trg on public.model_runs;
create trigger model_run_workflow_handoff_trg
  before insert or update of context, skill_id, user_id, runtime_kind, parent_run_id, parent_workflow_run_id, workflow_child_run_id on public.model_runs
  for each row execute function public.model_run_workflow_handoff_derive();
