-- F3 additive version seed; no existing app releases or grants are modified.
insert into public.model_versions (
 model_id, version, environment, status, input_schema_version, output_schema_version,
 engine_artifact_digest, shared_engine_digest, source_commit_sha, released_at, changelog, definition_manifest
) values ('finance-three-statement', '1.0.0', 'production', 'active', '1.0.0', '1.0.0',
 'sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70', 'sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70', '49c72dd654204251a38de06cdd85e84dde2b287d',
 '2026-09-05T00:00:00Z', 'F3 internal MIT extraction; deterministic three-statement forecast; synthetic and user facts; no live data.',
 '{"schema":"finance-three-statement.v1"}'::jsonb)
on conflict (model_id, version) do nothing;
do $$ begin
 if not exists (select 1 from public.model_versions where model_id = 'finance-three-statement' and version = '1.0.0'
 and environment = 'production' and status = 'active' and engine_artifact_digest = 'sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70'
 and shared_engine_digest = 'sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70' and input_schema_version = '1.0.0' and output_schema_version = '1.0.0'
 and source_commit_sha = '49c72dd654204251a38de06cdd85e84dde2b287d') then
 raise exception 'F3 release identity mismatch'; end if;
end $$;

-- Existing record_model_run / record_model_replay generate the UUID. Bind F0
-- metadata to the inserted row in the same transaction, including replay rows.
create function public.bind_three_statement_trial() returns trigger
language plpgsql set search_path = public as $$
declare trial jsonb;
begin
 if new.model_id <> 'finance-three-statement' then return new; end if;
 trial := new.runtime_manifest->'financeTrial';
 if trial is null or trial->>'skillId' is distinct from 'finance.three-statement-forecast'
 or trial->>'memberId' is distinct from new.user_id::text
 or trial->>'idempotencyKey' is distinct from new.idempotency_key
 or trial#>>'{adapter,digest}' is distinct from 'sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70'
 or (trial#>>'{outcome,status}' = 'succeeded') is distinct from (new.status = 'succeeded') then
 raise exception 'F3 trial binding mismatch'; end if;
 new.runtime_manifest := jsonb_set(new.runtime_manifest, '{financeTrial,runId}', to_jsonb(new.id::text));
 new.skill_id := 'finance.three-statement-forecast';
 return new;
end $$;
create trigger bind_three_statement_trial before insert on public.model_runs
for each row execute function public.bind_three_statement_trial();
revoke all on function public.bind_three_statement_trial() from public, anon, authenticated;
-- Rollback: disable FINANCE_THREE_STATEMENT_ENABLED. Retain immutable history.
