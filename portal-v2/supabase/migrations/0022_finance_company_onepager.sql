-- F2 additive version seed; no existing app releases or grants are modified.
insert into public.model_versions (
 model_id, version, environment, status, input_schema_version, output_schema_version,
 engine_artifact_digest, shared_engine_digest, source_commit_sha, released_at, changelog, definition_manifest
) values ('finance-company-onepager', '1.0.0', 'production', 'active', '1.0.0', '1.0.0',
 'sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25', 'sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25', '49c72dd654204251a38de06cdd85e84dde2b287d',
 '2026-09-05T00:00:00Z', 'F2 internal MIT extraction; deterministic research template; synthetic and user facts; no live data.',
 '{"schema":"finance-company-onepager.v1"}'::jsonb)
on conflict (model_id, version) do nothing;
do $$ begin
 if not exists (select 1 from public.model_versions where model_id = 'finance-company-onepager' and version = '1.0.0'
 and environment = 'production' and status = 'active' and engine_artifact_digest = 'sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25'
 and shared_engine_digest = 'sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25' and input_schema_version = '1.0.0' and output_schema_version = '1.0.0'
 and source_commit_sha = '49c72dd654204251a38de06cdd85e84dde2b287d') then
 raise exception 'F2 release identity mismatch'; end if;
end $$;

-- Existing record_model_run / record_model_replay generate the UUID. Bind F0
-- metadata to the inserted row in the same transaction, including replay rows.
create function public.bind_company_onepager_trial() returns trigger
language plpgsql set search_path = public as $$
declare trial jsonb;
begin
 if new.model_id <> 'finance-company-onepager' then return new; end if;
 trial := new.runtime_manifest->'financeTrial';
 if trial is null or trial->>'skillId' is distinct from 'research.company-onepager'
 or trial->>'memberId' is distinct from new.user_id::text
 or trial->>'idempotencyKey' is distinct from new.idempotency_key
 or trial#>>'{adapter,digest}' is distinct from 'sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25'
 or (trial#>>'{outcome,status}' = 'succeeded') is distinct from (new.status = 'succeeded') then
 raise exception 'F2 trial binding mismatch'; end if;
 new.runtime_manifest := jsonb_set(new.runtime_manifest, '{financeTrial,runId}', to_jsonb(new.id::text));
 new.skill_id := 'research.company-onepager';
 return new;
end $$;
create trigger bind_company_onepager_trial before insert on public.model_runs
for each row execute function public.bind_company_onepager_trial();
revoke all on function public.bind_company_onepager_trial() from public, anon, authenticated;
-- Rollback: disable FINANCE_COMPANY_ONEPAGER_ENABLED. Retain immutable history.
