-- 0010_model_run_skill_context.sql
-- Additive skill-system slice (spec valuation-skill-system-v1 §12.1 / ADR-VS-003).
--
-- Published migrations 0007-0009 remain byte-stable. This migration only ADDS
-- nullable/defaulted columns and replaces record_model_run with a
-- backward-compatible signature: every existing parameter (including
-- p_expected_version, which the production Supabase store still sends) keeps its
-- name, type and position; new skill-context parameters are appended with
-- defaults so callers built against 0008 continue to work unchanged.
-- Rollback: revert this file; all changes are additive (drop the added columns
-- and re-run the 0008 function body), old rows and old code keep reading old
-- columns.

alter table public.model_runs
  add column if not exists runtime_kind       text not null default 'model'
    check (runtime_kind in ('model','workflow')),
  add column if not exists skill_id           text,
  add column if not exists parent_run_id      uuid references public.model_runs(id) on delete set null,
  add column if not exists context            jsonb,
  add column if not exists version_tuple      jsonb,
  add column if not exists checks             jsonb not null default '[]'::jsonb,
  add column if not exists warnings           jsonb not null default '[]'::jsonb,
  add column if not exists source_references  jsonb not null default '[]'::jsonb,
  add column if not exists workflow_revision  integer;

create index if not exists model_runs_parent_run_idx on public.model_runs (parent_run_id);

comment on column public.model_runs.runtime_kind is
  'model | workflow. Defaults to model so pre-0010 rows keep their existing meaning.';
comment on column public.model_runs.skill_id is
  'Skill identity (e.g. equity.blth-dcf, investment.buffett-system-flow). Null for legacy runs.';
comment on column public.model_runs.parent_run_id is
  'Owning workflow run for child model runs (Buffett handoff). Owner-checked in the write RPC.';
comment on column public.model_runs.context is
  'RunContext (valuation date, entity, currency, unit). No secrets, no absolute paths.';
comment on column public.model_runs.version_tuple is
  'VersionTuple: skill/engine/input-schema/output-schema/source versions + release digest.';
comment on column public.model_runs.checks is
  'AuditCheck[] with source/engine/run scope (ADR-VS-004). Blocking failures must remain visible.';
comment on column public.model_runs.warnings is 'Warning[] (code + message).';
comment on column public.model_runs.source_references is
  'SourceReference[]: id/title/locator/checksum. Locators must not be local absolute paths.';
comment on column public.model_runs.workflow_revision is
  'Optimistic-concurrency revision for workflow runs only; null for model runs.';

-- ─────────────────────────────────────────────────────────────────────────────
-- record_model_run: same parameters as 0008 in the same order, with the skill
-- context appended as defaulted parameters. p_expected_version is retained
-- (production store contract; see tests/runs/rpc-signature-contract.test.ts).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.record_model_run(
  p_user_id                 uuid,
  p_model_id                text,
  p_expected_version        text,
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
  p_correlation_id          text,
  p_skill_id                text default null,
  p_runtime_kind            text default 'model',
  p_parent_run_id           uuid default null,
  p_context                 jsonb default null,
  p_version_tuple           jsonb default null,
  p_checks                  jsonb default '[]'::jsonb,
  p_warnings                jsonb default '[]'::jsonb,
  p_source_references       jsonb default '[]'::jsonb,
  p_workflow_revision       integer default null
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
  if p_runtime_kind not in ('model','workflow') then
    raise exception 'record_model_run: p_runtime_kind must be model|workflow' using errcode = '22023';
  end if;
  -- workflow rows must carry the workflow skill identity; model rows may omit skill_id
  if p_runtime_kind = 'workflow'
     and (p_skill_id is null or p_skill_id not like 'investment.%') then
    raise exception 'record_model_run: workflow runs require an investment.* skill_id' using errcode = '22023';
  end if;
  if p_parent_run_id is not null and not exists (
    select 1 from public.model_runs
     where id = p_parent_run_id and user_id = p_user_id
  ) then
    raise exception 'record_model_run: parent_run_id does not belong to the requesting owner'
      using errcode = '42501';
  end if;

  -- p_expected_version is a compare-and-set guard, not permission to select a release.
  select id into v_ver_id
    from public.model_versions
   where model_id = p_model_id
     and version = p_expected_version
     and status = 'active'
     and environment = 'production'
   limit 1;
  if v_ver_id is null then
    raise exception 'record_model_run: expected active production version not found for model_id=% version=%', p_model_id, p_expected_version
      using errcode = '22023';
  end if;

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
    runtime_kind, skill_id, parent_run_id, context, version_tuple,
    checks, warnings, source_references, workflow_revision,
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
    p_runtime_kind, p_skill_id, p_parent_run_id, p_context, p_version_tuple,
    coalesce(p_checks, '[]'::jsonb), coalesce(p_warnings, '[]'::jsonb),
    coalesce(p_source_references, '[]'::jsonb), p_workflow_revision,
    now(), now(), now()
  )
  on conflict (user_id, model_id, idempotency_key) do nothing
  returning id into v_run_id;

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
            jsonb_build_object('model_id', p_model_id, 'runtime_kind', p_runtime_kind,
                               'skill_id', p_skill_id));

  return v_run_id;
end $$;

revoke execute on function public.record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text,
  text,text,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)
  from public;
revoke execute on function public.record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text,
  text,text,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)
  from anon, authenticated;
grant execute on function public.record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text,
  text,text,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)
  to service_role;

comment on function public.record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text,
  text,text,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer) is
  'Service-role-only atomic terminal-write RPC. Backward-compatible with the 0008 signature (p_expected_version retained; skill-context parameters appended with defaults). Browser roles cannot execute it.';

-- ─────────────────────────────────────────────────────────────────────────────
-- record_model_replay: signature unchanged (0009 stays byte-stable). The replay
-- clone additionally carries the original run's skill/context evidence so a
-- replay of a skill-tagged run stays attributable; the application still cannot
-- swap owner/model/version/input/config/snapshot evidence.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.record_model_replay(
  p_user_id uuid,
  p_original_run_id uuid,
  p_expected_version text,
  p_idempotency_key text,
  p_status text,
  p_request_hash text,
  p_output_hash text,
  p_execution_manifest_hash text,
  p_result jsonb,
  p_result_display_summary jsonb,
  p_runtime_manifest jsonb,
  p_replay_result text,
  p_replay_diff jsonb,
  p_replay_unavailable_reason text,
  p_error_code text,
  p_error_stage text,
  p_safe_error_message text,
  p_correlation_id text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_original public.model_runs;
  v_version_status text;
  v_version text;
  v_run_id uuid;
  v_existing_request_hash text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'record_model_replay requires service_role' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and status = 'active'
  ) then
    raise exception 'record_model_replay requires an active server-derived owner' using errcode = '22023';
  end if;
  if p_status not in ('succeeded','failed') then
    raise exception 'record_model_replay: p_status must be succeeded|failed' using errcode = '22023';
  end if;
  if p_replay_result not in ('identical','drifted','unavailable') then
    raise exception 'record_model_replay: invalid replay_result' using errcode = '22023';
  end if;

  select r.* into v_original
  from public.model_runs r
  where r.id = p_original_run_id and r.user_id = p_user_id and r.status = 'succeeded';
  if not found then
    raise exception 'record_model_replay: original run not found for owner' using errcode = '42501';
  end if;

  select v.version, v.status into v_version, v_version_status
  from public.model_versions v where v.id = v_original.model_version_id;
  if v_version is distinct from p_expected_version then
    raise exception 'record_model_replay: expected version does not match original' using errcode = '22023';
  end if;
  if p_replay_result in ('identical','drifted') and v_version_status not in ('active','retired') then
    raise exception 'record_model_replay: blocked/unavailable version cannot execute' using errcode = '22023';
  end if;

  select id, request_hash into v_run_id, v_existing_request_hash
  from public.model_runs
  where user_id = p_user_id and model_id = v_original.model_id
    and idempotency_key = p_idempotency_key;
  if v_run_id is not null then
    if v_existing_request_hash is distinct from p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: key already belongs to another request' using errcode = '23505';
    end if;
    return v_run_id;
  end if;

  insert into public.model_runs (
    user_id, model_id, model_version_id, status, idempotency_key,
    request_hash, input_hash, output_hash, config_hash, snapshot_set_hash,
    provenance_hash, execution_manifest_hash, replay_of_run_id, replay_result,
    replay_diff, replay_unavailable_reason, provenance_status, runtime_manifest,
    submitted_input, effective_input, defaults_applied, input_schema_version,
    result, result_display_summary, output_schema_version, effective_config,
    runtime_kind, skill_id, parent_run_id, context, version_tuple,
    checks, warnings, source_references, workflow_revision,
    error_code, error_stage, safe_error_message, created_at, started_at, completed_at
  ) values (
    p_user_id, v_original.model_id, v_original.model_version_id, p_status, p_idempotency_key,
    p_request_hash, v_original.input_hash, p_output_hash, v_original.config_hash,
    v_original.snapshot_set_hash, v_original.provenance_hash, p_execution_manifest_hash,
    v_original.id, p_replay_result, coalesce(p_replay_diff, '[]'::jsonb),
    p_replay_unavailable_reason, v_original.provenance_status,
    coalesce(p_runtime_manifest, '{}'::jsonb), v_original.submitted_input,
    v_original.effective_input, v_original.defaults_applied, v_original.input_schema_version,
    p_result, p_result_display_summary,
    case when p_status = 'succeeded' then v_original.output_schema_version else null end,
    v_original.effective_config,
    v_original.runtime_kind, v_original.skill_id, v_original.parent_run_id,
    v_original.context, v_original.version_tuple,
    v_original.checks, v_original.warnings, v_original.source_references,
    v_original.workflow_revision,
    p_error_code, p_error_stage, p_safe_error_message,
    now(), now(), now()
  ) on conflict (user_id, model_id, idempotency_key) do nothing
  returning id into v_run_id;

  if v_run_id is null then
    select id, request_hash into v_run_id, v_existing_request_hash
    from public.model_runs
    where user_id = p_user_id and model_id = v_original.model_id
      and idempotency_key = p_idempotency_key;
    if v_run_id is null then
      raise exception 'record_model_replay: idempotency row unavailable after conflict';
    end if;
    if v_existing_request_hash is distinct from p_request_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: key already belongs to another request' using errcode = '23505';
    end if;
    return v_run_id;
  end if;

  insert into public.run_events (
    run_id, model_version_id, user_id, actor_type, actor_id,
    event_type, correlation_id, detail
  ) values (
    v_run_id, v_original.model_version_id, p_user_id, 'user', p_user_id,
    'run.replayed', p_correlation_id,
    jsonb_build_object('model_id', v_original.model_id,
      'original_run_id', v_original.id, 'replay_result', p_replay_result,
      'skill_id', v_original.skill_id)
  );
  return v_run_id;
end $$;

-- Grants from 0009 remain valid: the replay signature is unchanged.
