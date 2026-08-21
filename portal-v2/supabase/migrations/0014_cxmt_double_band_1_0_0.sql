-- 0014_cxmt_double_band_1_0_0.sql
-- WP-29, additive only. 0001-0013 remain byte-stable.
--
-- Publishes cxmt-double-band@1.0.0 (initial release: the independently accepted
-- CXMT V7.4 double-band engine/adapter/UI, source commit fa1c97d, zero behavior
-- change). This is a brand-new (model_id, version) row: nothing is retired and
-- no existing row is touched. The insert is idempotent (on conflict do nothing —
-- rows are never rewritten); afterwards every immutable identity field plus
-- status/environment/schema versions/digests/source SHA/released_at/changelog/
-- definition_manifest is re-verified null-safely with IS DISTINCT FROM, so a
-- missing seed (NULL) or a conflicting pre-existing row fails the migration
-- closed.
--
-- Rollback: delete the 1.0.0 row (no dependent runs reference it before the
-- release ships).

-- Step 1: seed 1.0.0 additively. Never rewrites an existing row (do nothing).
insert into public.model_versions (
  model_id, version, environment, status,
  input_schema_version, output_schema_version,
  engine_artifact_digest, shared_engine_digest, source_commit_sha,
  released_at, changelog, definition_manifest
) values
  ('cxmt-double-band', '1.0.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:9eae20d5bb2945077fe6ab5ce02950cb20675c79ade6c2f05ccb14ae4f980460',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   'fa1c97de31488137555fe23a4c443789bfb8d806',
   '2026-08-21T00:00:00Z',
   'Initial versioned release (1.0.0, WP-29): publishes the independently accepted CXMT V7.4 double-band engine/adapter/UI at fa1c97d with zero behavior change. Cycle path (explicit FCFF + Gordon terminal) and paradigm path (revenue-driven FCFF with terminal gross-margin adjustment and minority-interest deduction) remain strictly independent with path-local WACC/g; aggregation is ordered-envelope-v1 only (no hidden weighted average). Characterization suite pins the source-workbook golden anchors (cycle 18.8925200630516, paradigm 24.2112032700109 CNY/share) and both paths'' full EV→equity→per-share bridges (8 outputs); the two terminal-share-of-EV outputs are covered by construction invariants only (their pvTerminal/EV components are golden-anchored) and are counted conservatively as invariant_only. NOT Excel-verified (ADR-004). Skill equity.cxmt-double-band@0.1.0 / sourceModelVersion CXMT V7.4; input/output schema versions 1.0.0.',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 8, 'invariant_only', 2, 'uncovered', 0),
     'schema', 'osbornmodel.releases.v1'
   ))
on conflict (model_id, version) do nothing;

-- Step 2: null-safe postconditions over every immutable identity field plus
-- status/environment/schema/digests/source SHA/released_at/changelog/
-- definition_manifest. NULL (seed not effective / partial write) and a
-- conflicting value both fail the migration closed.
do $$
declare
  v100 record;
begin
  select * into v100 from public.model_versions
  where model_id = 'cxmt-double-band' and version = '1.0.0';

  if v100.model_id is null then
    raise exception '0014 invariant violated: cxmt-double-band@1.0.0 row missing after insert';
  end if;

  if v100.model_id is distinct from 'cxmt-double-band'
     or v100.version is distinct from '1.0.0'
     or v100.environment is distinct from 'production'
     or v100.status is distinct from 'active'
     or v100.input_schema_version is distinct from '1.0.0'
     or v100.output_schema_version is distinct from '1.0.0'
     or v100.engine_artifact_digest is distinct from 'sha256:9eae20d5bb2945077fe6ab5ce02950cb20675c79ade6c2f05ccb14ae4f980460'
     or v100.shared_engine_digest is distinct from 'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d'
     or v100.source_commit_sha is distinct from 'fa1c97de31488137555fe23a4c443789bfb8d806'
     or v100.released_at is distinct from '2026-08-21T00:00:00Z'::timestamptz
     or v100.changelog is distinct from 'Initial versioned release (1.0.0, WP-29): publishes the independently accepted CXMT V7.4 double-band engine/adapter/UI at fa1c97d with zero behavior change. Cycle path (explicit FCFF + Gordon terminal) and paradigm path (revenue-driven FCFF with terminal gross-margin adjustment and minority-interest deduction) remain strictly independent with path-local WACC/g; aggregation is ordered-envelope-v1 only (no hidden weighted average). Characterization suite pins the source-workbook golden anchors (cycle 18.8925200630516, paradigm 24.2112032700109 CNY/share) and both paths'' full EV→equity→per-share bridges (8 outputs); the two terminal-share-of-EV outputs are covered by construction invariants only (their pvTerminal/EV components are golden-anchored) and are counted conservatively as invariant_only. NOT Excel-verified (ADR-004). Skill equity.cxmt-double-band@0.1.0 / sourceModelVersion CXMT V7.4; input/output schema versions 1.0.0.'
     or v100.definition_manifest is distinct from jsonb_build_object(
          'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 8, 'invariant_only', 2, 'uncovered', 0),
          'schema', 'osbornmodel.releases.v1')
  then
    raise exception '0014 postcondition guard: cxmt-double-band@1.0.0 row differs from the published 1.0.0 release identity (null or conflicting value in an immutable field); refusing to proceed (rows are never rewritten — investigate the divergence instead)';
  end if;
end $$;
