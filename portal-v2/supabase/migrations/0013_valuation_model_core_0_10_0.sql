-- 0013_valuation_model_core_0_10_0.sql
-- WP-23 (second repair), additive only. 0001-0012 remain byte-stable.
--
-- Publishes valuation-model-core@0.10.0 (genuine three-statement release, schema
-- versions 1.1.0/1.1.0) and retires 0.9.0. Before retiring, the full existing
-- 0.9.0 row is validated null-safely with IS DISTINCT FROM over every immutable
-- field (including released_at, changelog and definition_manifest): any mismatch
-- (including NULL where a value is expected, or a conflicting value) fails the
-- migration closed. Retirement only runs when the exact expected old row is
-- present; the 0.9.0 row itself is never rewritten (only the mutable status
-- column transitions active → retired, permitted by model_versions_freeze_release).
-- Historical 0.9.0 runs stay replayable via the frozen module
-- (lib/engine/models/valuation-model-core/frozen-0.9.0.ts).
--
-- Rollback: delete the 0.10.0 row and set 0.9.0 back to 'active'.

-- Step 1: null-safe validation of the existing 0.9.0 row (fail-closed).
do $$
declare
  existing record;
begin
  select * into existing
  from public.model_versions
  where model_id = 'valuation-model-core' and version = '0.9.0';

  if not found then
    raise exception '0013 invariant violated: valuation-model-core@0.9.0 row missing (seeded by 0012); refusing to publish 0.10.0';
  end if;

  if existing.environment is distinct from 'production'
     or existing.input_schema_version is distinct from '1.0.0'
     or existing.output_schema_version is distinct from '1.0.0'
     or existing.engine_artifact_digest is distinct from 'sha256:aec892a2c5fb22b621e455d2578d5bd7f72be7b1a4175133db2589003256545b'
     or existing.shared_engine_digest is distinct from 'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d'
     or existing.source_commit_sha is distinct from '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f'
     or existing.released_at is distinct from '2026-08-20T00:00:00Z'::timestamptz
     or existing.changelog is distinct from 'Initial characterization release (0.9.0): generic FCFF DCF engine abstracted from valuation-workbench generic-dcf seven-sheet template. Assumption-driven and statement-FCFF input modes, mid-year discounting + Gordon terminal, EV→equity→per-share, constructive balance/cash-bridge deltas (0 by construction), WACC>g and finite-input rejection. Source workbook balance-sheet check failure surfaced as a non-blocking warning only. NOT Excel-verified (ADR-004).'
     or existing.definition_manifest is distinct from jsonb_build_object(
          'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 11, 'invariant_only', 0, 'uncovered', 0),
          'schema', 'osbornmodel.releases.v1')
  then
    raise exception '0013 immutability guard: existing model_versions row (valuation-model-core, 0.9.0) differs from the immutable 0.9.0 release identity (null or conflicting value in an immutable field); refusing to retire it or publish 0.10.0 (rows are never rewritten — investigate the divergence instead)';
  end if;

  if existing.status is distinct from 'active' and existing.status is distinct from 'retired' then
    raise exception '0013 invariant violated: valuation-model-core@0.9.0 has unexpected status %', existing.status;
  end if;
end $$;

-- Step 2: retire 0.9.0 — only reachable when the exact expected row was present
-- above (guard passed). Idempotent: no-op if already retired.
update public.model_versions
set status = 'retired'
where model_id = 'valuation-model-core' and version = '0.9.0' and status = 'active';

-- Step 3: seed 0.10.0 additively. Never rewrites an existing row (do nothing).
insert into public.model_versions (
  model_id, version, environment, status,
  input_schema_version, output_schema_version,
  engine_artifact_digest, shared_engine_digest, source_commit_sha,
  released_at, changelog, definition_manifest
) values
  ('valuation-model-core', '0.10.0', 'production', 'active',
   '1.1.0', '1.1.0',
   'sha256:c531bb95f5122c2ccdfe33d67d88b07af1be22105ae740f5b54b980cfc561bec',
   'sha256:903ccdf3753e5277713deb78d02637dbac1e69d79ffde8c2ac1f2f00a511cdca',
   'd0ce62351636832fab5878c1ac6c3d69388f30cf',
   '2026-08-20T00:00:00Z',
   'Genuine three-statement release (0.10.0, WP-23 second repair): engine-side explicit balance-sheet / cash-flow roll-forward (working capital, PP&E, retained earnings, cash, explicit revolver draw / no sweep), opening balances validated fail-closed, independent bs_balance / cash_bridge checks. Statement mode accepts six explicit statement component series (first-class text-series InputField type) with internal FCFF consistency validation and delivers the same truthful schedules. WACC x g sensitivity is part of the versioned output (clamped to declared bounds, null cells where WACC<=g). Assumption-mode default DCF numbers economically equivalent to 0.9.0. Schema versions 1.1.0. 0.9.0 remains registered/retired and byte-for-byte replayable via frozen-0.9.0.ts. NOT Excel-verified (ADR-004).',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 9, 'invariant_only', 4, 'uncovered', 0),
     'schema', 'osbornmodel.releases.v1'
   ))
on conflict (model_id, version) do nothing;

-- Step 4: post-conditions — 0.10.0 active with the manifest identity, 0.9.0 retired.
do $$
declare
  v010 record;
  v009 record;
begin
  select * into v010 from public.model_versions
  where model_id = 'valuation-model-core' and version = '0.10.0';
  select * into v009 from public.model_versions
  where model_id = 'valuation-model-core' and version = '0.9.0';

  if v010.model_id is null then
    raise exception '0013 invariant violated: valuation-model-core@0.10.0 row missing after insert';
  end if;
  if v010.environment is distinct from 'production'
     or v010.status is distinct from 'active'
     or v010.input_schema_version is distinct from '1.1.0'
     or v010.output_schema_version is distinct from '1.1.0'
     or v010.engine_artifact_digest is distinct from 'sha256:c531bb95f5122c2ccdfe33d67d88b07af1be22105ae740f5b54b980cfc561bec'
     or v010.shared_engine_digest is distinct from 'sha256:903ccdf3753e5277713deb78d02637dbac1e69d79ffde8c2ac1f2f00a511cdca'
  then
    raise exception '0013 postcondition guard: valuation-model-core@0.10.0 row differs from the published 0.10.0 release identity; refusing to proceed';
  end if;
  if v009.status is distinct from 'retired' then
    raise exception '0013 postcondition guard: valuation-model-core@0.9.0 must be retired after publishing 0.10.0 (found %)', v009.status;
  end if;
end $$;
