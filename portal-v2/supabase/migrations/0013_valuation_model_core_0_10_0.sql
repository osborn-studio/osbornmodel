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
   'sha256:42a5cc184a1694b017fb5726791b9dda38d3919839a84aa465ecacee3b264a39',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '4dfb1a21d7c4601d4a047c82b50d2cc0dc30a3a9',
   '2026-08-20T00:00:00Z',
   'Genuine three-statement release (0.10.0, WP-23 second repair): engine-side explicit balance-sheet / cash-flow roll-forward (working capital, PP&E roll-forward, retained earnings, cash, explicit revolver draw / no sweep), opening balances validated fail-closed, engine.bs_balance and engine.cash_bridge independently computed from both sides. Statement mode now accepts six explicit statement component series (first-class Core-local text-series field contract, shared engine types unchanged; FCFF/revenue/EBIT/D&A/CapEx/ΔWC) with internal FCFF consistency validation and delivers the same truthful schedules — the 0.9.0 ''statement scope limited'' caveat no longer applies. WACC×g sensitivity is part of the versioned output (clamped to declared bounds, null cells where WACC≤g). Assumption-mode default DCF numbers are economically equivalent to 0.9.0 (EV/equity/perShare byte-identical on the default vector). New input/output schema versions 1.1.0. 0.9.0 remains registered/retired and byte-for-byte replayable via frozen-0.9.0.ts. NOT Excel-verified (ADR-004).',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 9, 'invariant_only', 4, 'uncovered', 0),
     'schema', 'osbornmodel.releases.v1'
   ))
on conflict (model_id, version) do nothing;

-- Step 4: post-conditions — 0.10.0 active with the manifest identity, 0.9.0 retired.
-- WP-23 第三轮修复：新行的**全部**不可变字段（含 source_commit_sha / released_at /
-- changelog / definition_manifest）都以 IS DISTINCT FROM 做 null-safe 比对——
-- NULL（种子未生效 / 部分写入）与冲突值同样 fail-closed。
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
     or v010.engine_artifact_digest is distinct from 'sha256:42a5cc184a1694b017fb5726791b9dda38d3919839a84aa465ecacee3b264a39'
     or v010.shared_engine_digest is distinct from 'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d'
     or v010.source_commit_sha is distinct from '4dfb1a21d7c4601d4a047c82b50d2cc0dc30a3a9'
     or v010.released_at is distinct from '2026-08-20T00:00:00Z'::timestamptz
     or v010.changelog is distinct from 'Genuine three-statement release (0.10.0, WP-23 second repair): engine-side explicit balance-sheet / cash-flow roll-forward (working capital, PP&E roll-forward, retained earnings, cash, explicit revolver draw / no sweep), opening balances validated fail-closed, engine.bs_balance and engine.cash_bridge independently computed from both sides. Statement mode now accepts six explicit statement component series (first-class Core-local text-series field contract, shared engine types unchanged; FCFF/revenue/EBIT/D&A/CapEx/ΔWC) with internal FCFF consistency validation and delivers the same truthful schedules — the 0.9.0 ''statement scope limited'' caveat no longer applies. WACC×g sensitivity is part of the versioned output (clamped to declared bounds, null cells where WACC≤g). Assumption-mode default DCF numbers are economically equivalent to 0.9.0 (EV/equity/perShare byte-identical on the default vector). New input/output schema versions 1.1.0. 0.9.0 remains registered/retired and byte-for-byte replayable via frozen-0.9.0.ts. NOT Excel-verified (ADR-004).'
     or v010.definition_manifest is distinct from jsonb_build_object(
          'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 9, 'invariant_only', 4, 'uncovered', 0),
          'schema', 'osbornmodel.releases.v1')
  then
    raise exception '0013 postcondition guard: valuation-model-core@0.10.0 row differs from the published 0.10.0 release identity (null or conflicting value in an immutable field); refusing to proceed';
  end if;
  if v009.status is distinct from 'retired' then
    raise exception '0013 postcondition guard: valuation-model-core@0.9.0 must be retired after publishing 0.10.0 (found %)', v009.status;
  end if;
end $$;
