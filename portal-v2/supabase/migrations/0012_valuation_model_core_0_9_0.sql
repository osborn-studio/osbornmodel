-- 0012_valuation_model_core_0_9_0.sql
-- WP-23, additive only. 0001-0011 remain byte-stable.
--
-- valuation-model-core@0.9.0 is already published in lib/engine/releases.json
-- (engine artifact digest unchanged by WP-23 — the audit layer is attached
-- outside the frozen engine closure), but model_versions has no row for it.
-- Durable runs require the exact active production version row
-- (record_model_run compare-and-set, 0008), so database release/storage
-- requires this seed. No columns, functions or existing rows change.
--
-- Rollback: delete the seeded row (no dependant runs reference it before
-- the workbench ships).

insert into public.model_versions (
  model_id, version, environment, status,
  input_schema_version, output_schema_version,
  engine_artifact_digest, shared_engine_digest, source_commit_sha,
  released_at, changelog, definition_manifest
) values
  ('valuation-model-core', '0.9.0', 'production', 'active',
   '1.0.0', '1.0.0',
   'sha256:aec892a2c5fb22b621e455d2578d5bd7f72be7b1a4175133db2589003256545b',
   'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d',
   '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f',
   '2026-08-20T00:00:00Z',
   'Initial characterization release (0.9.0): generic FCFF DCF engine abstracted from valuation-workbench generic-dcf seven-sheet template. Assumption-driven and statement-FCFF input modes, mid-year discounting + Gordon terminal, EV→equity→per-share, constructive balance/cash-bridge deltas (0 by construction), WACC>g and finite-input rejection. Source workbook balance-sheet check failure surfaced as a non-blocking warning only. NOT Excel-verified (ADR-004).',
   jsonb_build_object(
     'verificationMaturity', jsonb_build_object('excel_verified', 0, 'characterization', 11, 'invariant_only', 0, 'uncovered', 0),
     'schema', 'osbornmodel.releases.v1'
   ))
-- Immutability (WP-23 review fix): an existing (model_id, version) row is NEVER
-- rewritten. First run inserts; re-runs are no-ops (do nothing). If a row already
-- exists but differs from the immutable 0.9.0 identity below, the equality guard
-- fails the migration closed instead of silently keeping or overwriting it.
on conflict (model_id, version) do nothing;

do $$
declare
  existing record;
begin
  select * into existing
  from public.model_versions
  where model_id = 'valuation-model-core' and version = '0.9.0';

  if not found then
    raise exception '0012 invariant violated: valuation-model-core@0.9.0 row missing after insert';
  end if;

  if existing.environment <> 'production'
     or existing.status <> 'active'
     or existing.input_schema_version <> '1.0.0'
     or existing.output_schema_version <> '1.0.0'
     or existing.engine_artifact_digest <> 'sha256:aec892a2c5fb22b621e455d2578d5bd7f72be7b1a4175133db2589003256545b'
     or existing.shared_engine_digest <> 'sha256:6624fd7be42a3b1021a3aaa73dcca3c6e045825b0b5c4db40e58888dbe51ec0d'
     or existing.source_commit_sha <> '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f'
  then
    raise exception '0012 immutability guard: existing model_versions row (valuation-model-core, 0.9.0) differs from the immutable 0.9.0 release identity; refusing to proceed (rows are never rewritten — publish a new version instead)';
  end if;
end $$;
