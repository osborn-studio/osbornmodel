-- 0009_model_run_history_replay.sql
-- Additive history/replay slice. Published migrations 0007/0008 remain byte-stable.

alter table public.model_runs
  add column if not exists replay_diff jsonb not null default '[]'::jsonb,
  add column if not exists replay_unavailable_reason text;

alter table public.model_runs drop constraint if exists model_runs_replay_evidence_check;
alter table public.model_runs add constraint model_runs_replay_evidence_check check (
  (replay_result = 'not_requested' and replay_of_run_id is null and replay_diff = '[]'::jsonb
    and replay_unavailable_reason is null)
  or
  (replay_result in ('identical','drifted') and replay_of_run_id is not null
    and status = 'succeeded' and replay_unavailable_reason is null)
  or
  (replay_result = 'unavailable' and replay_of_run_id is not null
    and status = 'failed' and replay_unavailable_reason is not null)
);

-- Owner list: security-invoker + explicit auth.uid() filter + table RLS. The tuple
-- comparison implements stable newest-first pagination by (created_at,id).
create or replace function public.list_own_model_runs(
  p_model_id text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 25
) returns setof public.model_runs
language sql stable security invoker set search_path = '' as $$
  select r.*
  from public.model_runs r
  where r.user_id = auth.uid()
    and (p_model_id is null or r.model_id = p_model_id)
    and (p_from is null or r.created_at >= p_from)
    and (p_to is null or r.created_at <= p_to)
    and (
      p_cursor_created_at is null
      or (r.created_at, r.id) < (p_cursor_created_at, p_cursor_id)
    )
  order by r.created_at desc, r.id desc
  limit greatest(1, least(coalesce(p_limit, 25), 51));
$$;

revoke execute on function public.list_own_model_runs(text,timestamptz,timestamptz,timestamptz,uuid,integer)
  from public, anon;
grant execute on function public.list_own_model_runs(text,timestamptz,timestamptz,timestamptz,uuid,integer)
  to authenticated;

-- Admin list: service-only and purpose-audited. A single list event is appended in
-- the same transaction; opening a detail uses the existing per-run admin_read_run RPC.
create or replace function public.admin_list_model_runs(
  p_actor_user_id uuid,
  p_purpose_code text,
  p_model_id text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 25,
  p_correlation_id text default null
) returns setof public.model_runs
language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'admin_list_model_runs requires service_role' using errcode = '42501';
  end if;
  select role into v_role from public.profiles
   where id = p_actor_user_id and status = 'active';
  if v_role is distinct from 'admin' then
    raise exception 'admin_list_model_runs: caller is not admin' using errcode = '42501';
  end if;
  if p_purpose_code not in (
    'owner_data_inspection', 'incident_response', 'compliance_review',
    'reproducibility_audit', 'support_investigation'
  ) then
    raise exception 'admin_list_model_runs: purpose_code not in allowlist' using errcode = '22023';
  end if;

  insert into public.run_events (
    actor_type, actor_id, event_type, purpose_code, correlation_id, detail
  ) values (
    'admin', p_actor_user_id, 'admin.run_list', p_purpose_code, p_correlation_id,
    jsonb_strip_nulls(jsonb_build_object(
      'model_id', p_model_id, 'from', p_from, 'to', p_to,
      'cursor_created_at', p_cursor_created_at, 'cursor_id', p_cursor_id,
      'limit', greatest(1, least(coalesce(p_limit, 25), 51))
    ))
  );

  return query
  select r.*
  from public.model_runs r
  where (p_model_id is null or r.model_id = p_model_id)
    and (p_from is null or r.created_at >= p_from)
    and (p_to is null or r.created_at <= p_to)
    and (
      p_cursor_created_at is null
      or (r.created_at, r.id) < (p_cursor_created_at, p_cursor_id)
    )
  order by r.created_at desc, r.id desc
  limit greatest(1, least(coalesce(p_limit, 25), 51));
end $$;

revoke execute on function public.admin_list_model_runs(uuid,text,text,timestamptz,timestamptz,timestamptz,uuid,integer,text)
  from public, anon, authenticated;
grant execute on function public.admin_list_model_runs(uuid,text,text,timestamptz,timestamptz,timestamptz,uuid,integer,text)
  to service_role;

-- Replay writes clone the retained execution envelope inside PostgreSQL. The
-- application cannot swap owner/model/version/input/config/snapshot evidence.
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
    v_original.effective_config, p_error_code, p_error_stage, p_safe_error_message,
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
      'original_run_id', v_original.id, 'replay_result', p_replay_result)
  );
  return v_run_id;
end $$;

revoke execute on function public.record_model_replay(uuid,uuid,text,text,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.record_model_replay(uuid,uuid,text,text,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text,text,text,text)
  to service_role;

comment on column public.model_runs.replay_diff is
  'Exact field-level replay drift evidence using RFC 6901 JSON Pointer paths. Empty for non-drift runs.';
comment on column public.model_runs.replay_unavailable_reason is
  'Stable non-secret reason when replay_result=unavailable; never causes fall-forward to the active version.';
comment on function public.record_model_replay(uuid,uuid,text,text,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text,text,text,text) is
  'Service-only atomic replay write. Clones owner/model/version/input/config/snapshot evidence from the original succeeded run and records only the new replay result/runtime/diff.';

-- One compact row per active user/action. The atomic upsert prevents concurrent
-- requests from racing past the bound and stores no request payload.
create table if not exists public.run_api_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('submit','list','detail','replay')),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (user_id, action)
);
alter table public.run_api_rate_limits enable row level security;
revoke all on public.run_api_rate_limits from public, anon, authenticated;

create or replace function public.consume_run_api_rate_limit(
  p_user_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_allowed boolean := false;
  v_now timestamptz := clock_timestamp();
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'consume_run_api_rate_limit requires service_role' using errcode = '42501';
  end if;
  if p_action not in ('submit','list','detail','replay')
     or p_limit < 1 or p_window_seconds < 1 or p_window_seconds > 3600 then
    raise exception 'consume_run_api_rate_limit: invalid bound' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and status = 'active') then
    raise exception 'consume_run_api_rate_limit: active user required' using errcode = '42501';
  end if;

  insert into public.run_api_rate_limits (user_id, action, window_started_at, request_count)
  values (p_user_id, p_action, v_now, 1)
  on conflict (user_id, action) do update set
    window_started_at = case
      when public.run_api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= v_now
        then v_now else public.run_api_rate_limits.window_started_at end,
    request_count = case
      when public.run_api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= v_now
        then 1 else public.run_api_rate_limits.request_count + 1 end
  where public.run_api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= v_now
     or public.run_api_rate_limits.request_count < p_limit
  returning true into v_allowed;
  return coalesce(v_allowed, false);
end $$;

revoke execute on function public.consume_run_api_rate_limit(uuid,text,integer,integer)
  from public, anon, authenticated;
grant execute on function public.consume_run_api_rate_limit(uuid,text,integer,integer)
  to service_role;
comment on table public.run_api_rate_limits is
  'Atomic bounded-window counters for confidential run APIs. One row per active user/action; no request payload or secret data.';
