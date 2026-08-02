\set ON_ERROR_STOP on
begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'history-a@example.invalid', now(), now()),
  ('10000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'history-b@example.invalid', now(), now()),
  ('10000000-0000-4000-8000-000000000013', 'authenticated', 'authenticated', 'history-admin@example.invalid', now(), now());

update public.profiles set status = 'active', role = case id
  when '10000000-0000-4000-8000-000000000013' then 'admin' else 'owner' end
where id in (
  '10000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000000013'
);

select set_config('request.jwt.claim.role', 'service_role', true);

select public.record_model_run(
  '10000000-0000-4000-8000-000000000011', 'msm', '0.9.0',
  'history-original-0001', 'succeeded', '{"x":1}', '{"x":2}', '{"x":2}', '{"currency":"USD"}',
  repeat('a',64), repeat('b',64), repeat('c',64), repeat('d',64), repeat('e',64), repeat('f',64), repeat('1',64),
  '{"outputs":{"score":42}}', '{"score":42}', '1.0.0', '1.0.0', '{"runtime":"edge-v8"}',
  null, 'not_requested', 'not_applicable', null, null, null, 'history-original'
) as original_id \gset

-- Retiring a version must not break replay of retained history.
update public.model_versions set status = 'retired'
where model_id = 'msm' and version = '0.9.0';

select public.record_model_replay(
  '10000000-0000-4000-8000-000000000011', :'original_id', '0.9.0',
  'history-replay-0001', 'succeeded', repeat('2',64), repeat('c',64), repeat('3',64),
  '{"outputs":{"score":42}}', '{"score":42}', '{"runtime":"edge-v8","replay":true}',
  'identical', '[]', null, null, null, null, 'history-replay'
) as replay_id \gset

select 1 / (r.user_id = o.user_id)::integer as cloned_owner,
       1 / (r.model_id = o.model_id)::integer as cloned_model,
       1 / (r.model_version_id = o.model_version_id)::integer as cloned_version,
       1 / (r.effective_input = o.effective_input)::integer as cloned_input,
       1 / (r.effective_config = o.effective_config)::integer as cloned_config,
       1 / (r.snapshot_set_hash = o.snapshot_set_hash)::integer as cloned_snapshot_hash,
       1 / (r.replay_result = 'identical')::integer as identical_recorded
from public.model_runs r join public.model_runs o on o.id = r.replay_of_run_id
where r.id = :'replay_id';

-- Cross-owner replay attempts are rejected before insert.
do $$
begin
  perform public.record_model_replay(
    '10000000-0000-4000-8000-000000000012',
    (select id from public.model_runs where idempotency_key = 'history-original-0001'), '0.9.0',
    'history-cross-owner', 'failed', repeat('4',64), null, repeat('5',64),
    null, null, '{}', 'unavailable', '[]', 'artifact_missing',
    'ARTIFACT_UNAVAILABLE', 'preflight', 'unavailable', 'history-cross-owner'
  );
  raise exception 'expected cross-owner rejection';
exception when insufficient_privilege then null;
end $$;

-- Blocked versions can only produce explicit unavailable evidence, never execute.
update public.model_versions set status = 'blocked'
where model_id = 'msm' and version = '0.9.0';
select public.record_model_replay(
  '10000000-0000-4000-8000-000000000011', :'original_id', '0.9.0',
  'history-unavailable-0001', 'failed', repeat('6',64), null, repeat('7',64),
  null, null, '{"runtime":"edge-v8","replay":true}',
  'unavailable', '[]', 'artifact_blocked', 'ARTIFACT_UNAVAILABLE',
  'preflight', '模型制品不可用', 'history-blocked'
) as unavailable_id \gset

select 1 / (replay_result = 'unavailable' and replay_unavailable_reason = 'artifact_blocked')::integer
  as blocked_is_explicitly_unavailable
from public.model_runs where id = :'unavailable_id';

-- Admin list appends exactly one purpose-labelled audit event.
select count(*) as list_events_before from public.run_events
where actor_id = '10000000-0000-4000-8000-000000000013' and event_type = 'admin.run_list' \gset
select count(*) as admin_visible_count from public.admin_list_model_runs(
  '10000000-0000-4000-8000-000000000013', 'reproducibility_audit',
  'msm', null, null, null, null, 25, 'history-admin-list'
) \gset
select count(*) as list_events_after from public.run_events
where actor_id = '10000000-0000-4000-8000-000000000013' and event_type = 'admin.run_list' \gset
select 1 / (:admin_visible_count::integer = 3)::integer as admin_saw_all_three,
       1 / (:list_events_after::integer = :list_events_before::integer + 1)::integer as admin_list_audited;

-- Browser role sees only its own stable cursor and cannot invoke service-only writes.
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000011', true);
select 1 / (count(*) = 2)::integer as first_page_is_bounded
from public.list_own_model_runs('msm', null, null, null, null, 2);
select 1 / (count(distinct user_id) = 1 and min(user_id::text) = auth.uid()::text)::integer as owner_list_isolated
from public.list_own_model_runs(null, null, null, null, null, 25);
select 1 / (not has_function_privilege(
  'authenticated',
  'public.record_model_replay(uuid,uuid,text,text,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text,text,text,text)',
  'execute'
))::integer as browser_cannot_record_replay;
select 1 / (not has_function_privilege(
  'authenticated', 'public.consume_run_api_rate_limit(uuid,text,integer,integer)', 'execute'
))::integer as browser_cannot_forge_rate_counters;

reset role;
select set_config('request.jwt.claim.role', 'service_role', true);
select 1 / public.consume_run_api_rate_limit(
  '10000000-0000-4000-8000-000000000011', 'replay', 2, 60
)::integer as rate_first_allowed;
select 1 / public.consume_run_api_rate_limit(
  '10000000-0000-4000-8000-000000000011', 'replay', 2, 60
)::integer as rate_second_allowed;
select 1 / (not public.consume_run_api_rate_limit(
  '10000000-0000-4000-8000-000000000011', 'replay', 2, 60
))::integer as rate_third_denied;
rollback;
\echo '0009 model run history/replay acceptance: PASS'
