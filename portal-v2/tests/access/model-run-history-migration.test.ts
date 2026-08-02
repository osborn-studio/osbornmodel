import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const path = resolve(__dirname, "../../supabase/migrations/0009_model_run_history_replay.sql");
const sql = readFileSync(path, "utf8");

describe("0009 run history + replay boundary", () => {
  it("adds explicit immutable replay diff and unavailable evidence", () => {
    expect(sql).toMatch(/add column if not exists replay_diff jsonb not null default '\[\]'/i);
    expect(sql).toMatch(/add column if not exists replay_unavailable_reason text/i);
    expect(sql).toMatch(/model_runs_replay_evidence_check/i);
  });

  it("lists owner history with auth.uid, stable tuple cursor and a hard limit", () => {
    expect(sql).toMatch(/function public\.list_own_model_runs/i);
    expect(sql).toMatch(/r\.user_id = auth\.uid\(\)/i);
    expect(sql).toMatch(/\(r\.created_at, r\.id\) < \(p_cursor_created_at, p_cursor_id\)/i);
    expect(sql).toMatch(/least\(coalesce\(p_limit, 25\), 51\)/i);
    expect(sql).toMatch(/revoke execute[\s\S]*list_own_model_runs[\s\S]*from public, anon/i);
  });

  it("makes admin list service-only, allowlisted, and audit-atomic", () => {
    expect(sql).toMatch(/admin_list_model_runs requires service_role/i);
    expect(sql).toMatch(/purpose_code not in allowlist/i);
    expect(sql).toMatch(/'admin\.run_list'/i);
    expect(sql).toMatch(/grant execute[\s\S]*admin_list_model_runs[\s\S]*to service_role/i);
    expect(sql).toMatch(/revoke execute[\s\S]*admin_list_model_runs[\s\S]*from public, anon, authenticated/i);
  });

  it("clones the original envelope and never resolves replay to the active version", () => {
    expect(sql).toMatch(/select r\.\* into v_original[\s\S]*r\.id = p_original_run_id[\s\S]*r\.user_id = p_user_id/i);
    expect(sql).toMatch(/v_original\.model_version_id/i);
    expect(sql).toMatch(/v_original\.effective_input/i);
    expect(sql).toMatch(/v_original\.effective_config/i);
    expect(sql).toMatch(/v_original\.snapshot_set_hash/i);
    expect(sql).not.toMatch(/where\s+model_id\s*=\s*p_model_id[\s\S]*status\s*=\s*'active'/i);
  });

  it("denies browser execution of replay writes", () => {
    expect(sql).toMatch(/revoke execute on function public\.record_model_replay[\s\S]*from public, anon, authenticated/i);
    expect(sql).toMatch(/grant execute on function public\.record_model_replay[\s\S]*to service_role/i);
  });

  it("atomically rate-limits every confidential run API without payload storage", () => {
    expect(sql).toMatch(/create table if not exists public\.run_api_rate_limits/i);
    expect(sql).toMatch(/primary key \(user_id, action\)/i);
    expect(sql).toMatch(/on conflict \(user_id, action\) do update/i);
    expect(sql).toMatch(/request_count < p_limit/i);
    expect(sql).toMatch(/consume_run_api_rate_limit requires service_role/i);
    expect(sql).toMatch(/revoke execute[\s\S]*consume_run_api_rate_limit[\s\S]*from public, anon, authenticated/i);
    const tableBody = sql.match(/create table if not exists public\.run_api_rate_limits\s*\(([\s\S]*?)\);/i)?.[1];
    expect(tableBody).toBeTruthy();
    expect(tableBody).not.toMatch(/request_body|input|result|secret/i);
  });

  it("does not delete or rewrite existing run history", () => {
    expect(sql).not.toMatch(/delete\s+from\s+public\.model_runs/i);
    expect(sql).not.toMatch(/truncate/i);
    expect(sql).not.toMatch(/drop\s+table/i);
  });
});
