-- Fourteen additive, supplied-source research candidates; no member grant changes.
-- Initial-release pins must match the packaged reader before either flag is enabled.
do $$
declare
  skill text;
  model text;
  release_digest text := 'sha256:bfb3f74c74f0505b67ed50314ddfd32f8bc26bf786be5d876b97bc1431ab2c89';
  source_commit text := '388c7553a268695eac055dbfed8665c7520a51dc';
begin
  foreach skill in array array[
    'equity.stock-analysis','research.industry-onepager','research.company-deep-report',
    'research.industry-deep-report','research.initiating-coverage','research.industry-commentary',
    'research.earnings-commentary','research.event-commentary','research.value-chain-report',
    'research.thematic-report','research.policy-report','research.macro-report',
    'research.industry-strategy','research.diligence-report'
  ] loop
    model := 'finance-lab-research-' || replace(skill, '.', '-');
    insert into public.model_versions (
      model_id,version,environment,status,input_schema_version,output_schema_version,
      engine_artifact_digest,shared_engine_digest,source_commit_sha,released_at,changelog,definition_manifest
    ) values (
      model,'2.0.0','production','active','2.0.0','2.0.0',
      release_digest,release_digest,source_commit,now(),
      'Supplied-source research candidate; AI evidence review, always pending human review; no live-data or publication claim.',
      jsonb_build_object('schema','finance-lab-research-retention/v2','skillId',skill,
        'backendVersion','2.0.0-supplied-source','upstreamReferenceCommit','49c72dd654204251a38de06cdd85e84dde2b287d')
    ) on conflict (model_id,version) do nothing;
    if not exists (
      select 1 from public.model_versions v where v.model_id=model and v.version='2.0.0'
      and v.environment='production' and v.status='active'
      and v.input_schema_version='2.0.0' and v.output_schema_version='2.0.0'
      and v.engine_artifact_digest=release_digest and v.shared_engine_digest=release_digest
      and v.source_commit_sha=source_commit and v.definition_manifest->>'skillId'=skill
    ) then raise exception 'Finance Lab research release identity mismatch'; end if;
  end loop;
end $$;

create function public.bind_finance_lab_research() returns trigger
language plpgsql set search_path=public as $$
declare meta jsonb; artifact jsonb; skill text;
begin
  select v.definition_manifest->>'skillId' into skill from public.model_versions v
    where v.id=new.model_version_id and v.model_id=new.model_id
    and v.definition_manifest->>'schema'='finance-lab-research-retention/v2';
  if skill is null then
    if new.model_id like 'finance-lab-research-%' then raise exception 'Unregistered Finance Lab research model'; end if;
    return new;
  end if;
  meta:=new.runtime_manifest->'financeLabResearch'; artifact:=meta->'artifact';
  if jsonb_typeof(meta) is distinct from 'object'
    or meta->>'schema' is distinct from 'finance-lab-research-retention/v2'
    or meta->>'releaseDigest' is distinct from 'sha256:bfb3f74c74f0505b67ed50314ddfd32f8bc26bf786be5d876b97bc1431ab2c89'
    or jsonb_typeof(artifact) is distinct from 'object'
    or artifact->>'schema' is distinct from 'finance-research-artifact/v2'
    or artifact->>'version' is distinct from '2.0.0-supplied-source'
    or artifact->>'ownerId' is distinct from new.user_id::text
    or artifact->>'skillId' is distinct from skill
    or new.skill_id is distinct from skill
    or new.model_id is distinct from 'finance-lab-research-' || replace(skill,'.','-')
    or artifact->>'status' is distinct from 'done'
    or artifact->'reportAvailable' is distinct from 'true'::jsonb
    or artifact->'result'->>'skillId' is distinct from skill
    or artifact->'result'->>'status' is distinct from 'needs-human-review'
    or artifact->'result' is distinct from new.result->'financeLabResearch'
    or artifact->>'jobId' is distinct from new.context->>'jobId'
    or artifact->'result'->>'mode' is distinct from new.context->>'mode'
    or coalesce(artifact->'result'->>'mode','') not in ('sample','sample_derived','user')
    or new.status is distinct from 'succeeded'
    or new.runtime_kind is distinct from 'model'
    or new.provenance_status is distinct from 'partial'
  then raise exception 'Finance Lab research metadata mismatch'; end if;
  return new;
end $$;
create trigger bind_finance_lab_research before insert on public.model_runs
for each row execute function public.bind_finance_lab_research();
revoke all on function public.bind_finance_lab_research() from public,anon,authenticated;
-- Rollback: disable FINANCE_LAB_V2_RESEARCH_ENABLED; preserve immutable research evidence.
