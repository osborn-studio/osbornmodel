\set ON_ERROR_STOP on
begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values ('10000000-0000-4000-8000-000000000021', 'authenticated', 'authenticated',
  'rollback-owner@example.invalid', now(), now());
update public.profiles set status = 'active', role = 'owner'
where id = '10000000-0000-4000-8000-000000000021';
select set_config('request.jwt.claim.role', 'service_role', true);

select public.record_model_run(
  '10000000-0000-4000-8000-000000000021', 'msm', '0.9.0',
  'rollback-original-0001', 'succeeded', '{}', '{}', '{}', '{}',
  repeat('a',64), repeat('b',64), repeat('c',64), repeat('d',64), repeat('e',64), repeat('f',64), repeat('1',64),
  '{"outputs":{"score":1}}', '{"score":1}', '1.0.0', '1.0.0', '{"runtime":"edge-v8"}',
  null, 'not_requested', 'not_applicable', null, null, null, 'rollback-original'
) as original_id \gset

-- Simulate an explicitly approved successor activation without modifying either artifact.
update public.model_versions set status = 'retired'
where model_id = 'msm' and version = '0.9.0';
insert into public.model_versions (
  model_id, version, environment, status, input_schema_version, output_schema_version,
  definition_manifest, definition_hash, engine_artifact_digest, shared_engine_digest,
  source_commit_sha, supersedes_id, changelog
) select
  model_id, '0.9.1', environment, 'active', input_schema_version, output_schema_version,
  definition_manifest, definition_hash, repeat('9',64), shared_engine_digest,
  repeat('9',40), id, 'Synthetic rollback rehearsal successor; transaction always rolls back'
from public.model_versions where model_id = 'msm' and version = '0.9.0';

-- An old application instance cannot stamp the successor while 0.9.1 is active.
do $$
begin
  perform public.record_model_run(
    '10000000-0000-4000-8000-000000000021', 'msm', '0.9.0',
    'rollback-race-rejected', 'failed', '{}', '{}', '{}', '{}',
    repeat('2',64), null, null, null, null, null, null, null, null,
    '1.0.0', null, '{}', null, 'not_requested', 'not_applicable',
    'EXPECTED', 'preflight', 'expected mismatch', 'rollback-race'
  );
  raise exception 'expected old application version rejection';
exception when invalid_parameter_value then null;
end $$;

-- Roll back activation for NEW runs; both release rows remain preserved.
update public.model_versions set status = 'retired'
where model_id = 'msm' and version = '0.9.1';
update public.model_versions set status = 'active'
where model_id = 'msm' and version = '0.9.0';

select public.record_model_run(
  '10000000-0000-4000-8000-000000000021', 'msm', '0.9.0',
  'rollback-new-run-0001', 'succeeded', '{}', '{}', '{}', '{}',
  repeat('3',64), repeat('b',64), repeat('c',64), repeat('d',64), repeat('e',64), repeat('f',64), repeat('4',64),
  '{"outputs":{"score":1}}', '{"score":1}', '1.0.0', '1.0.0', '{"runtime":"edge-v8"}',
  null, 'not_requested', 'not_applicable', null, null, null, 'rollback-new-run'
) as after_rollback_id \gset

select public.record_model_replay(
  '10000000-0000-4000-8000-000000000021', :'original_id', '0.9.0',
  'rollback-replay-0001', 'succeeded', repeat('5',64), repeat('c',64), repeat('6',64),
  '{"outputs":{"score":1}}', '{"score":1}', '{"runtime":"edge-v8","replay":true}',
  'identical', '[]', null, null, null, null, 'rollback-replay'
) as replay_id \gset

select 1 / ((select status = 'active' from public.model_versions where model_id='msm' and version='0.9.0'))::integer
  as prior_version_reactivated;
select 1 / ((select status = 'retired' from public.model_versions where model_id='msm' and version='0.9.1'))::integer
  as successor_preserved_retired;
select 1 / (count(*) = 3)::integer as original_new_and_replay_preserved
from public.model_runs
where id in (:'original_id', :'after_rollback_id', :'replay_id');
select 1 / (count(distinct model_version_id) = 1)::integer as all_evidence_bound_to_exact_prior_artifact
from public.model_runs
where id in (:'original_id', :'after_rollback_id', :'replay_id');

rollback;
\echo '0009 model version rollback acceptance: PASS'
