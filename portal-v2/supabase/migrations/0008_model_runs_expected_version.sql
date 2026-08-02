-- 0008_model_runs_expected_version.sql
-- Forward-only evolution of the 0007 terminal-write RPC.
--
-- 0007 is already published and must remain byte-stable. This migration replaces its
-- pre-activation signature with an exact-version compare-and-set guard. The trusted
-- application passes the release version it actually executed; PostgreSQL requires
-- that exact row to still be the active production release in the same transaction.
-- A deployment/version race therefore fails closed instead of stamping another artifact.

-- Remove the weaker pre-guard overload so it cannot remain callable beside the current
-- RPC on databases that already applied 0007.
drop function if exists record_model_run(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text);

create or replace function record_model_run(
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

  -- p_expected_version is a compare-and-set guard, not permission to select a release:
  -- the row must still be the one active production version in this transaction.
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

revoke execute on function record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  from public;
revoke execute on function record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  from anon, authenticated;
grant execute on function record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  to service_role;

comment on function record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text) is
  'Service-role-only atomic terminal-write RPC. The server supplies its verified owner and reviewed expected version; PostgreSQL requires that exact version to be active and resolves model_version_id/timestamps atomically. Browser roles cannot execute it.';
