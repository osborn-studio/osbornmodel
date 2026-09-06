-- F5 additive release identities. No grants or prior migration bytes are changed.
insert into public.model_versions (model_id, version, environment, status,
 input_schema_version, output_schema_version, engine_artifact_digest,
 shared_engine_digest, source_commit_sha, released_at, changelog, definition_manifest)
values ('equity-transaction-comps', '1.0.0', 'production', 'active', '1.0.0', '1.0.0', 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f', 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f', '49c72dd654204251a38de06cdd85e84dde2b287d', '2026-09-05T00:00:00Z', 'F5 MIT extraction; synthetic and user-provided bounded portfolio and review inputs only.', '{"schema":"portfolio-review.v1","skillId":"equity.transaction-comps"}'::jsonb),
('finance-portfolio-diagnosis', '1.0.0', 'production', 'active', '1.0.0', '1.0.0', 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f', 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f', '49c72dd654204251a38de06cdd85e84dde2b287d', '2026-09-05T00:00:00Z', 'F5 MIT extraction; synthetic and user-provided bounded portfolio and review inputs only.', '{"schema":"portfolio-review.v1","skillId":"finance.portfolio-diagnosis"}'::jsonb),
('finance-investment-review', '1.0.0', 'production', 'active', '1.0.0', '1.0.0', 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f', 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f', '49c72dd654204251a38de06cdd85e84dde2b287d', '2026-09-05T00:00:00Z', 'F5 MIT extraction; synthetic and user-provided bounded portfolio and review inputs only.', '{"schema":"portfolio-review.v1","skillId":"finance.investment-review"}'::jsonb)
on conflict (model_id, version) do nothing;
do $$
declare model text;
begin
 foreach model in array array['equity-transaction-comps','finance-portfolio-diagnosis','finance-investment-review'] loop
  if not exists (select 1 from public.model_versions where model_id = model and version = '1.0.0'
   and environment = 'production' and status = 'active'
   and input_schema_version = '1.0.0' and output_schema_version = '1.0.0'
   and engine_artifact_digest = 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f' and shared_engine_digest = 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f'
   and source_commit_sha = '49c72dd654204251a38de06cdd85e84dde2b287d') then
   raise exception 'F5 release identity mismatch';
  end if;
 end loop;
end $$;

-- Reuse F0 immutable model_runs and its atomic UUID/idempotency transaction.
create function public.bind_portfolio_review_trial() returns trigger
language plpgsql set search_path = public as $$
declare trial jsonb; expected_skill text;
begin
 expected_skill := case new.model_id
  when 'equity-transaction-comps' then 'equity.transaction-comps'
  when 'finance-portfolio-diagnosis' then 'finance.portfolio-diagnosis'
  when 'finance-investment-review' then 'finance.investment-review'
  else null end;
 if expected_skill is null then return new; end if;
 trial := new.runtime_manifest->'financeTrial';
 if trial is null or trial->>'skillId' is distinct from expected_skill
  or trial->>'memberId' is distinct from new.user_id::text
  or trial->>'idempotencyKey' is distinct from new.idempotency_key
  or trial#>>'{adapter,digest}' is distinct from 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f'
  or trial#>>'{adapter,version}' is distinct from '1.0.0'
  or trial#>>'{version,releaseDigest}' is distinct from 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f'
  or trial#>>'{generator,digest}' is distinct from 'sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f'
  or trial#>>'{generator,implementation}' is distinct from new.model_id
  or coalesce(trial->>'mode','') not in ('sample','upload')
  or (trial#>>'{outcome,status}' = 'succeeded') is distinct from (new.status = 'succeeded') then
  raise exception 'F5 trial binding mismatch';
 end if;
 new.runtime_manifest := jsonb_set(new.runtime_manifest, '{financeTrial,runId}', to_jsonb(new.id::text));
 new.skill_id := expected_skill;
 return new;
end $$;
create trigger bind_portfolio_review_trial before insert on public.model_runs
for each row execute function public.bind_portfolio_review_trial();
revoke all on function public.bind_portfolio_review_trial() from public, anon, authenticated;
-- Rollback: disable the relevant FINANCE_* flag; retain immutable run/event history.
