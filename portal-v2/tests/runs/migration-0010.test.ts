// Static / contract tests for supabase/migrations/0010_model_run_skill_context.sql (WP-12).
// Same style as tests/access/model-runs-migration.test.ts: no live PG in Vitest;
// these prove the structural invariants the migration must uphold.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATION = resolve(__dirname, "../../supabase/migrations/0010_model_run_skill_context.sql");
const M9 = resolve(__dirname, "../../supabase/migrations/0009_model_run_history_replay.sql");
const sql = readFileSync(MIGRATION, "utf8");
const sql9 = readFileSync(M9, "utf8");

const NEW_COLUMNS = [
  ["runtime_kind", "text"],
  ["skill_id", "text"],
  ["parent_run_id", "uuid"],
  ["context", "jsonb"],
  ["version_tuple", "jsonb"],
  ["checks", "jsonb"],
  ["warnings", "jsonb"],
  ["source_references", "jsonb"],
  ["workflow_revision", "integer"],
] as const;

describe("0010: additive-only schema change (rollback-safe)", () => {
  it.each(NEW_COLUMNS)("adds column %s (%s) with if not exists", (column, type) => {
    expect(sql).toMatch(
      new RegExp(`add\\s+column\\s+if\\s+not\\s+exists\\s+${column}\\s+${type}`, "i"),
    );
  });

  it("drops no columns, tables, or published migrations", () => {
    expect(sql).not.toMatch(/drop\s+column/i);
    expect(sql).not.toMatch(/drop\s+table/i);
    expect(sql).not.toMatch(/drop\s+function/i);
  });

  it("keeps pre-0010 rows readable: runtime_kind defaults to 'model', jsonb arrays default to []", () => {
    expect(sql).toMatch(/runtime_kind\s+text\s+not\s+null\s+default\s+'model'/i);
    expect(sql).toMatch(/checks\s+jsonb\s+not\s+null\s+default\s+'\[\]'::jsonb/i);
    expect(sql).toMatch(/warnings\s+jsonb\s+not\s+null\s+default\s+'\[\]'::jsonb/i);
    expect(sql).toMatch(/source_references\s+jsonb\s+not\s+null\s+default\s+'\[\]'::jsonb/i);
  });

  it("constrains runtime_kind to model|workflow", () => {
    expect(sql).toMatch(/check\s*\(\s*runtime_kind\s+in\s*\('model','workflow'\)\s*\)/i);
  });
});

describe("0010: record_model_run boundary (prior review requirement)", () => {
  const fnMatch = sql.match(
    /create\s+or\s+replace\s+function\s+public\.record_model_run\s*\(([\s\S]*?)\)\s*returns\s+uuid/i,
  )!;
  const params = Array.from(fnMatch[1].matchAll(/\bp_(\w+)/g)).map((m) => `p_${m[1]}`);

  it("retains p_expected_version in the replaced signature", () => {
    expect(params).toContain("p_expected_version");
  });

  it("keeps the 0008 parameter order prefix intact for backward compatibility", () => {
    // First 28 params are exactly the 0008 signature; skill params are appended after.
    expect(params.slice(0, 28)).toEqual([
      "p_user_id", "p_model_id", "p_expected_version", "p_idempotency_key", "p_status",
      "p_submitted_input", "p_effective_input", "p_defaults_applied", "p_effective_config",
      "p_request_hash", "p_input_hash", "p_output_hash", "p_config_hash",
      "p_snapshot_set_hash", "p_provenance_hash", "p_execution_manifest_hash",
      "p_result", "p_result_display_summary", "p_input_schema_version",
      "p_output_schema_version", "p_runtime_manifest", "p_replay_of_run_id",
      "p_replay_result", "p_provenance_status", "p_error_code", "p_error_stage",
      "p_safe_error_message", "p_correlation_id",
    ]);
  });

  it("appends the skill-context parameters with defaults", () => {
    expect(params.slice(28)).toEqual([
      "p_skill_id", "p_runtime_kind", "p_parent_run_id", "p_context", "p_version_tuple",
      "p_checks", "p_warnings", "p_source_references", "p_workflow_revision",
    ]);
    const appended = fnMatch[1].slice(fnMatch[1].indexOf("p_skill_id"));
    for (const p of ["p_skill_id", "p_parent_run_id", "p_context", "p_version_tuple", "p_workflow_revision"]) {
      expect(appended).toMatch(new RegExp(`${p}\\s+\\w+\\s+default\\s+null`, "i"));
    }
  });

  it("still resolves the version server-side from p_expected_version (compare-and-set kept)", () => {
    expect(sql).toMatch(/version\s*=\s*p_expected_version[\s\S]{0,200}status\s*=\s*'active'/i);
  });

  it("enforces parent_run_id owner check (IDOR guard inside the write RPC)", () => {
    expect(sql).toMatch(
      /parent_run_id[\s\S]{0,200}where\s+id\s*=\s*p_parent_run_id\s+and\s+user_id\s*=\s*p_user_id/i,
    );
  });

  it("requires workflow runs to carry an investment.* skill identity", () => {
    expect(sql).toMatch(/workflow runs require an investment\.\* skill_id/i);
  });
});

describe("0010: replay compatibility", () => {
  const sig = (text: string, fn: string) => {
    const match = text.match(
      new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${fn}\\s*\\(([\\s\\S]*?)\\)\\s*returns\\s+uuid`, "i"),
    )!;
    return Array.from(match[1].matchAll(/\bp_(\w+)/g)).map((m) => `p_${m[1]}`);
  };

  it("keeps record_model_replay's signature byte-compatible with 0009", () => {
    expect(sig(sql, "record_model_replay")).toEqual(sig(sql9, "record_model_replay"));
  });

  it("replay clones skill/context evidence from the original run (attributability)", () => {
    const insert = sql.slice(sql.indexOf("insert into public.model_runs", sql.indexOf("record_model_replay")));
    for (const col of ["skill_id", "runtime_kind", "parent_run_id", "context", "version_tuple", "checks", "warnings", "source_references", "workflow_revision"]) {
      expect(insert).toMatch(new RegExp(`v_original\\.${col}`));
    }
  });
});

describe("0010: security posture unchanged (IDOR/RLS boundaries)", () => {
  it("adds no RLS policy and grants nothing new to browser roles", () => {
    expect(sql).not.toMatch(/create\s+policy/i);
    expect(sql).not.toMatch(/grant\s+[^;]*\sto\s+(anon|authenticated|public)/i);
  });

  it("keeps record_model_run executable only by service_role", () => {
    expect(sql).toMatch(/revoke\s+execute[\s\S]*?record_model_run[\s\S]*?from\s+anon,\s*authenticated/i);
    expect(sql).toMatch(/grant\s+execute[\s\S]*?record_model_run[\s\S]*?to\s+service_role/i);
    expect(sql).toMatch(/record_model_run requires service_role/i);
  });

  it("record_model_replay keeps service_role-only enforcement", () => {
    expect(sql).toMatch(/record_model_replay requires service_role/i);
  });
});
