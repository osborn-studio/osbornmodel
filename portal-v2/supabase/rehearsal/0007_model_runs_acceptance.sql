\set ON_ERROR_STOP on

-- Functional acceptance for migration 0007. Run against a disposable/rehearsal
-- Supabase database after all migrations. The transaction is always rolled back.
begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'run-owner-a@example.invalid', now(), now()),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'run-owner-b@example.invalid', now(), now()),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'run-admin@example.invalid', now(), now());

update public.profiles
set status = 'active',
    role = case id
      when '10000000-0000-4000-8000-000000000003' then 'admin'
      else 'owner'
    end
where id in (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003'
);

select set_config('request.jwt.claim.role', 'service_role', true);

select 1 / (to_regprocedure(
  'public.record_model_run(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)'
) is null)::integer as weaker_rpc_overload_removed;

-- The reviewed app version is a compare-and-set guard: another/retired version cannot
-- be selected, and an activation race fails instead of silently stamping the wrong code.
do $$
begin
  perform public.record_model_run(
    '10000000-0000-4000-8000-000000000001', 'msm', '9.9.9',
    'acceptance-version-mismatch', 'failed', '{}', '{}', '{}', '{}',
    repeat('6', 64), null, null, null, null, null, null, null, null,
    '1.0.0', null, '{}', null, 'not_requested', 'not_applicable',
    'EXPECTED', 'preflight', 'expected mismatch', 'acceptance-version-mismatch'
  );
  raise exception 'expected exact-version guard rejection';
exception
  when invalid_parameter_value then
    if sqlerrm not like '%expected active production version not found%' then
      raise;
    end if;
end $$;

select public.record_model_run(
  p_user_id => '10000000-0000-4000-8000-000000000001',
  p_model_id => 'msm',
  p_expected_version => '0.9.0',
  p_idempotency_key => 'acceptance-owner-a-0001',
  p_status => 'succeeded',
  p_submitted_input => '{"revenue":100}',
  p_effective_input => '{"revenue":100}',
  p_defaults_applied => '{}',
  p_effective_config => '{"currency":"USD"}',
  p_request_hash => repeat('a', 64),
  p_input_hash => repeat('b', 64),
  p_output_hash => repeat('c', 64),
  p_config_hash => repeat('d', 64),
  p_snapshot_set_hash => repeat('e', 64),
  p_provenance_hash => repeat('f', 64),
  p_execution_manifest_hash => repeat('1', 64),
  p_result => '{"score":42}',
  p_result_display_summary => '{"headline":"accepted"}',
  p_input_schema_version => '1.0.0',
  p_output_schema_version => '1.0.0',
  p_runtime_manifest => '{"node":"22.23.1"}',
  p_replay_of_run_id => null,
  p_replay_result => 'not_requested',
  p_provenance_status => 'not_applicable',
  p_error_code => null,
  p_error_stage => null,
  p_safe_error_message => null,
  p_correlation_id => 'acceptance-a-1'
) as owner_a_run_id \gset

-- Same owner/model/key/request must return the same run id.
select public.record_model_run(
  p_user_id => '10000000-0000-4000-8000-000000000001',
  p_model_id => 'msm',
  p_expected_version => '0.9.0',
  p_idempotency_key => 'acceptance-owner-a-0001',
  p_status => 'succeeded',
  p_submitted_input => '{"revenue":100}',
  p_effective_input => '{"revenue":100}',
  p_defaults_applied => '{}',
  p_effective_config => '{"currency":"USD"}',
  p_request_hash => repeat('a', 64),
  p_input_hash => repeat('b', 64),
  p_output_hash => repeat('c', 64),
  p_config_hash => repeat('d', 64),
  p_snapshot_set_hash => repeat('e', 64),
  p_provenance_hash => repeat('f', 64),
  p_execution_manifest_hash => repeat('1', 64),
  p_result => '{"score":42}',
  p_result_display_summary => '{"headline":"accepted"}',
  p_input_schema_version => '1.0.0',
  p_output_schema_version => '1.0.0',
  p_runtime_manifest => '{"node":"22.23.1"}',
  p_replay_of_run_id => null,
  p_replay_result => 'not_requested',
  p_provenance_status => 'not_applicable',
  p_error_code => null,
  p_error_stage => null,
  p_safe_error_message => null,
  p_correlation_id => 'acceptance-a-2'
) as owner_a_duplicate_id \gset

select 1 / (:'owner_a_run_id'::uuid = :'owner_a_duplicate_id'::uuid)::integer
  as same_idempotent_run;

-- A changed request under the same idempotency key must fail closed.
do $$
begin
  perform public.record_model_run(
    '10000000-0000-4000-8000-000000000001', 'msm', '0.9.0',
    'acceptance-owner-a-0001', 'failed', '{}', '{}', '{}', '{}',
    repeat('9', 64), null, null, null, null, null, null, null, null,
    '1.0.0', null, '{}', null, 'not_requested', 'not_applicable',
    'EXPECTED', 'acceptance', 'expected failure', 'acceptance-a-conflict'
  );
  raise exception 'expected IDEMPOTENCY_CONFLICT';
exception
  when unique_violation then
    if sqlerrm not like '%IDEMPOTENCY_CONFLICT%' then
      raise;
    end if;
end $$;

select public.record_model_run(
  '10000000-0000-4000-8000-000000000002', 'msm', '0.9.0',
  'acceptance-owner-b-0001', 'failed', '{}', '{}', '{}', '{}',
  repeat('8', 64), null, null, null, null, null, null, null, null,
  '1.0.0', null, '{}', null, 'not_requested', 'not_applicable',
  'EXPECTED', 'acceptance', 'expected failure', 'acceptance-b-1'
) as owner_b_run_id \gset

-- A replay link cannot cross the owner/model boundary.
do $$
begin
  perform public.record_model_run(
    '10000000-0000-4000-8000-000000000001', 'msm', '0.9.0',
    'acceptance-owner-a-replay-cross-owner', 'failed', '{}', '{}', '{}', '{}',
    repeat('7', 64), null, null, null, null, null, null, null, null,
    '1.0.0', null, '{}',
    (select id from public.model_runs where idempotency_key = 'acceptance-owner-b-0001'),
    'mismatch', 'not_applicable',
    'EXPECTED', 'acceptance', 'expected failure', 'acceptance-cross-owner'
  );
  raise exception 'expected cross-owner replay rejection';
exception
  when insufficient_privilege then null;
end $$;

-- Terminal evidence is immutable even to privileged direct SQL callers.
do $$
begin
  update public.model_runs
  set safe_error_message = 'tampered'
  where idempotency_key = 'acceptance-owner-a-0001';
  raise exception 'expected terminal run immutability rejection';
exception
  when raise_exception then
    if sqlerrm not like '%terminal run rows are immutable%' then
      raise;
    end if;
end $$;

-- The admin read is server-mediated and appends its audit event atomically.
select count(*) as admin_events_before
from public.run_events
where run_id = :'owner_a_run_id' and event_type = 'admin.run_read' \gset

select (public.admin_read_run(
  '10000000-0000-4000-8000-000000000003',
  :'owner_a_run_id',
  'reproducibility_audit',
  'acceptance-admin-read'
)).id as admin_read_run_id \gset

select count(*) as admin_events_after
from public.run_events
where run_id = :'owner_a_run_id' and event_type = 'admin.run_read' \gset

select 1 / (:'admin_read_run_id'::uuid = :'owner_a_run_id'::uuid)::integer
  as admin_read_returned_requested_run;
select 1 / (:admin_events_after::integer = :admin_events_before::integer + 1)::integer
  as admin_read_appended_one_event;

-- Browser roles have RLS owner isolation and no RPC execution privilege.
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

select current_user, auth.uid(), auth.role(), count(*) as visible_runs, array_agg(user_id) as visible_owners
from public.model_runs;
select 1 / (count(*) = 1)::integer as owner_a_isolated
from public.model_runs;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select 1 / (count(*) = 1)::integer as owner_b_isolated
from public.model_runs;

select 1 / (not has_function_privilege(
    'authenticated',
    'public.record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)',
    'execute'
  ))::integer as authenticated_cannot_record;

reset role;
rollback;

\echo '0007 model run acceptance: PASS'
