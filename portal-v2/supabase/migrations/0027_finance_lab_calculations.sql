-- Five additive supplied-input candidates. Flags and exact existing grants gate execution.
-- No prior kernel, version, run or member grant is changed by this migration.
do $$
declare
  entry record;
  digest text := 'sha256:be4da61abc01f77b362c0b55d4ff34b1cdc1e3d374359e083e96ea4a26e72d80';
  source_commit text := '6e7ab759844fffe37b82da9209f5a24d4638ea2a';
begin
  for entry in select * from (values
    ('finance-lab-v2-dcf', 'equity.dcf-workbook'),
    ('finance-lab-v2-sensitivity', 'finance.sensitivity-analysis'),
    ('finance-lab-v2-candlestick', 'equity.candlestick-analysis'),
    ('finance-lab-v2-macro-tracker', 'finance.macro-tracker'),
    ('finance-lab-v2-stock-monitoring', 'equity.stock-monitoring')
  ) as candidates(model_id, skill_id) loop
    insert into public.model_versions (
      model_id, version, environment, status, input_schema_version, output_schema_version,
      engine_artifact_digest, shared_engine_digest, source_commit_sha, released_at, changelog, definition_manifest
    ) values (
      entry.model_id, '2.0.0', 'production', 'active', '2.0.0', '2.0.0', digest, digest, source_commit,
      '2026-09-06T00:00:00Z',
      'Finance Lab v2 supplied-input calculation candidate; no live feed, automatic monitoring or native Office export.',
      jsonb_build_object('schema', 'finance-lab-calculation/2.0.0', 'skillId', entry.skill_id,
        'status', 'candidate', 'upstreamReferenceCommit', '49c72dd654204251a38de06cdd85e84dde2b287d')
    ) on conflict (model_id, version) do nothing;
    if not exists (
      select 1 from public.model_versions v where v.model_id = entry.model_id and v.version = '2.0.0'
      and v.environment = 'production' and v.status = 'active'
      and v.input_schema_version = '2.0.0' and v.output_schema_version = '2.0.0'
      and v.engine_artifact_digest = digest and v.shared_engine_digest = digest
      and v.source_commit_sha = source_commit and v.definition_manifest->>'skillId' = entry.skill_id
    ) then raise exception 'Finance Lab calculation release identity mismatch'; end if;
  end loop;
end $$;

create function public.bind_finance_lab_calculation() returns trigger
language plpgsql set search_path = public as $$
declare meta jsonb; expected_skill text;
begin
  expected_skill := case new.model_id
    when 'finance-lab-v2-dcf' then 'equity.dcf-workbook'
    when 'finance-lab-v2-sensitivity' then 'finance.sensitivity-analysis'
    when 'finance-lab-v2-candlestick' then 'equity.candlestick-analysis'
    when 'finance-lab-v2-macro-tracker' then 'finance.macro-tracker'
    when 'finance-lab-v2-stock-monitoring' then 'equity.stock-monitoring'
    else null end;
  if expected_skill is null then return new; end if;
  meta := new.runtime_manifest->'financeLabCalculation';
  if meta is null
    or meta->>'schemaVersion' is distinct from 'finance-lab-calculation/2.0.0'
    or meta->>'memberId' is distinct from new.user_id::text
    or meta->>'skillId' is distinct from expected_skill
    or new.skill_id is distinct from expected_skill
    or meta->>'modelId' is distinct from new.model_id
    or meta->>'version' is distinct from '2.0.0'
    or meta->>'kernelDigest' is distinct from 'sha256:be4da61abc01f77b362c0b55d4ff34b1cdc1e3d374359e083e96ea4a26e72d80'
    or meta->>'inputHash' is distinct from new.input_hash
    or meta->>'outputHash' is distinct from new.output_hash
    or meta->>'runtime' is distinct from 'vercel-nodejs'
    or meta->>'verificationStatus' is distinct from 'candidate'
    or coalesce(meta->>'mode', '') not in ('sample', 'sample_derived', 'user')
    or new.status is distinct from 'succeeded'
  then raise exception 'Finance Lab calculation metadata mismatch'; end if;
  return new;
end $$;
create trigger bind_finance_lab_calculation before insert on public.model_runs
for each row execute function public.bind_finance_lab_calculation();
revoke all on function public.bind_finance_lab_calculation() from public, anon, authenticated;
-- Rollback: disable FINANCE_LAB_V2_CALCULATIONS_ENABLED; retain immutable saved evidence.
