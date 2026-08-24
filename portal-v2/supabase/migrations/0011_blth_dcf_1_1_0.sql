-- 0011_blth_dcf_1_1_0.sql
-- Review-fix (WP-28 remediation), additive only.
--
-- 0007-0010 remain byte-stable (0007's blth-dcf 1.0.0 seed digest was briefly
-- rewritten in-place by WP-28; that edit has been reverted — published migrations
-- must never be mutated, and release identity is immutable). This migration:
--   1. inserts blth-dcf 1.1.0 as the single active production version
--      (additive audit layer; numeric outputs identical to 1.0.0 goldens);
--   2. retires blth-dcf 1.0.0 WITHOUT touching its row identity, digest or
--      changelog — historical runs keep pointing at the immutable release.
--
-- Replay compatibility: record_model_replay (0010) already accepts
-- status in ('active','retired') for identical/drifted replays, so pre-change
-- 1.0.0 runs remain replayable after this migration (the application routes
-- replay by stored version and projects the frozen 1.0.0 result shape).
-- record_model_run keeps requiring the active version, so new writes target 1.1.0.
--
-- Rollback: mark 1.1.0 retired / 1.0.0 active again; no columns or functions change.

-- Single active production version per model: retire 1.0.0 first, then add 1.1.0.
update public.model_versions
   set status = 'retired'
 where model_id = 'blth-dcf'
   and version = '1.0.0'
   and status = 'active';

insert into public.model_versions (
  model_id, version, environment, status,
  input_schema_version, output_schema_version,
  engine_artifact_digest, shared_engine_digest, source_commit_sha,
  released_at, changelog, definition_manifest
) values
  ('blth-dcf', '1.1.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:b7bc1b205a3444c21e3f08ff106158608b63d4409970af39628d8cafd7621b80',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-08-20T00:00:00Z',
   'Review-fix hardening release (WP-28 remediation). Additive audit layer on top of 1.0.0: cross-field validation with typed error codes, layered source/engine/run AuditChecks, lineage-aware source golden anchor, five-indication contribution evidence, terminal-share warning. Numeric outputs byte-identical to 1.0.0 goldens; 1.0.0 remains immutable and replayable via the frozen legacy result-shape projection.',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 3, 'characterization', 0, 'invariant_only', 5, 'uncovered', 3),
     'schema', 'osbornmodel.releases.v1'
   ))
on conflict (model_id, version) do update
  set status = 'active',
      engine_artifact_digest = excluded.engine_artifact_digest,
      shared_engine_digest = excluded.shared_engine_digest,
      changelog = excluded.changelog,
      definition_manifest = excluded.definition_manifest;

-- Immutability guard: 1.0.0's recorded artifact digest must stay the value it was
-- published with (0007). A drifted database seed fails loudly instead of silently
-- rewriting release history.
do $$
declare
  v_digest text;
  v_expected text := 'sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943';
begin
  select engine_artifact_digest into v_digest
    from public.model_versions
   where model_id = 'blth-dcf' and version = '1.0.0';
  if v_digest is distinct from v_expected then
    raise exception 'blth-dcf@1.0.0 immutable release digest drifted: expected %, found %', v_expected, coalesce(v_digest, 'NULL');
  end if;
end $$;
