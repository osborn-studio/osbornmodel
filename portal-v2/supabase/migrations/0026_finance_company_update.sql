-- F6 additive version seed; no existing app releases or grants are modified.
insert into public.model_versions (
 model_id, version, environment, status, input_schema_version, output_schema_version,
 engine_artifact_digest, shared_engine_digest, source_commit_sha, released_at, changelog, definition_manifest
) values ('finance-company-update', '1.0.0', 'production', 'active', '1.0.0', '1.0.0',
 'sha256:d335da87f5675bb22f3ce4528f22a0a8e512d57eefaa595eb5333d065b81a12c', 'sha256:d335da87f5675bb22f3ce4528f22a0a8e512d57eefaa595eb5333d065b81a12c', '49c72dd654204251a38de06cdd85e84dde2b287d',
 '2026-09-05T00:00:00Z', 'F6 internal MIT extraction; deterministic incremental update; synthetic and user facts; no live data.',
 '{"schema":"finance-company-update.v1","skillId":"research.company-update"}'::jsonb)
on conflict (model_id, version) do nothing;
do $$ begin
 if not exists (select 1 from public.model_versions where model_id = 'finance-company-update' and version = '1.0.0'
 and environment = 'production' and status = 'active' and engine_artifact_digest = 'sha256:d335da87f5675bb22f3ce4528f22a0a8e512d57eefaa595eb5333d065b81a12c'
 and shared_engine_digest = 'sha256:d335da87f5675bb22f3ce4528f22a0a8e512d57eefaa595eb5333d065b81a12c' and input_schema_version = '1.0.0' and output_schema_version = '1.0.0'
 and source_commit_sha = '49c72dd654204251a38de06cdd85e84dde2b287d') then
 raise exception 'F6 release identity mismatch'; end if;
end $$;

-- Existing record_model_run / record_model_replay generate the UUID. Bind F0
-- metadata to the inserted row in the same transaction, including replay rows.
create function public.bind_company_update_trial() returns trigger
language plpgsql set search_path = public as $$
declare trial jsonb; payload jsonb; baseline public.model_runs%rowtype;
begin
 if new.model_id <> 'finance-company-update' then return new; end if;
 trial := new.runtime_manifest->'financeTrial';
 if trial is null or trial->>'skillId' is distinct from 'research.company-update'
 or trial->>'memberId' is distinct from new.user_id::text
 or trial->>'idempotencyKey' is distinct from new.idempotency_key
 or trial#>>'{adapter,digest}' is distinct from 'sha256:d335da87f5675bb22f3ce4528f22a0a8e512d57eefaa595eb5333d065b81a12c'
 or trial#>>'{adapter,version}' is distinct from '1.0.0'
 or trial#>>'{version,releaseDigest}' is distinct from trial#>>'{adapter,digest}'
 or trial#>>'{generator,digest}' is distinct from trial#>>'{adapter,digest}'
 or trial#>>'{generator,implementation}' is distinct from new.model_id
 or coalesce(trial->>'mode','') not in ('sample','upload')
 or new.status is distinct from 'succeeded'
 or (trial#>>'{outcome,status}' = 'succeeded') is distinct from (new.status = 'succeeded') then
 raise exception 'F6 trial binding mismatch'; end if;
 -- Every update points backwards to an already persisted owner-scoped successful run.
 -- The server also recomputes the snapshot and all canonical hashes on every read.
 payload := (new.effective_input->>'payload')::jsonb;
 if payload->>'baselineRunId' is null or payload->>'baselineRunId' = new.id::text
 or payload->>'baselineRunId' is distinct from payload#>>'{baseline,runId}'
 or payload#>>'{baseline,snapshotDigest}' !~ '^sha256:[a-f0-9]{64}$'
 or payload#>>'{baseline,snapshotDigest}' is null then
 raise exception 'F6 baseline binding missing'; end if;
 select * into baseline from public.model_runs where id = (payload->>'baselineRunId')::uuid;
 if not found then raise exception 'F6 baseline missing'; end if;
 if baseline.user_id is distinct from new.user_id or baseline.status is distinct from 'succeeded'
 or baseline.skill_id is null
 or baseline.output_hash is distinct from payload#>>'{baseline,outputHash}'
 or not ((baseline.model_id = 'finance-company-onepager' and baseline.skill_id = 'research.company-onepager')
      or (baseline.model_id = 'finance-company-update' and baseline.skill_id = 'research.company-update'))
 or payload#>>'{current,version_id}' is not distinct from payload#>>'{baseline,snapshot,version_id}'
 or coalesce(payload#>>'{current,as_of}','') <= coalesce(payload#>>'{baseline,snapshot,as_of}','') then
 raise exception 'F6 baseline lineage mismatch'; end if;
 new.runtime_manifest := jsonb_set(new.runtime_manifest, '{financeTrial,runId}', to_jsonb(new.id::text));
 new.skill_id := 'research.company-update';
 return new;
end $$;
create trigger bind_company_update_trial before insert on public.model_runs
for each row execute function public.bind_company_update_trial();
revoke all on function public.bind_company_update_trial() from public, anon, authenticated;
-- Rollback: disable FINANCE_COMPANY_UPDATE_ENABLED. Retain immutable history.
