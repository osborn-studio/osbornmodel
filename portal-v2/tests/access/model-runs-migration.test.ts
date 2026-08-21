// Static / contract tests for supabase/migrations/0007_model_runs.sql and its rehearsal
// compensation file. There is no live PG in Vitest; these tests read the SQL text and
// prove structural invariants the runtime is supposed to enforce.
//
// If any assertion here regresses, the DB slice no longer matches the ADR-005 / spec
// §8.1-§8.8 / §10 / §12.1 contracts and must be fixed before merge.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATION_PATH = resolve(__dirname, "../../supabase/migrations/0007_model_runs.sql");
const VERSION_GUARD_PATH = resolve(__dirname, "../../supabase/migrations/0008_model_runs_expected_version.sql");
const REHEARSAL_PATH = resolve(__dirname, "../../supabase/rehearsal/0007_model_runs_rehearsal.sql");
const RELEASES_PATH  = resolve(__dirname, "../../lib/engine/releases.json");

const baseSql = readFileSync(MIGRATION_PATH, "utf8");
const versionGuardSql = readFileSync(VERSION_GUARD_PATH, "utf8");
// Latest RPC migration first makes single-match regexes inspect the effective function,
// while the concatenated base still proves all 0007 table/RLS/seed contracts.
const sql = `${versionGuardSql}\n${baseSql}`;
const rehearsal = readFileSync(REHEARSAL_PATH, "utf8");
const releases = JSON.parse(readFileSync(RELEASES_PATH, "utf8")) as {
  releases: Array<{ modelId: string; version: string; engineArtifactDigest: string; sourceCommitSha: string }>;
};

const TABLES = ["model_versions", "model_runs", "run_events"] as const;
type Table = (typeof TABLES)[number];

// ─────────────────────────────────────────────────────────────────────────────
// Structural: every table exists, has RLS enabled, and is created idempotently.
// ─────────────────────────────────────────────────────────────────────────────
describe("0007: every declared table is created idempotently", () => {
  it.each(TABLES)("declares create table if not exists %s (…)", (t: Table) => {
    expect(sql).toMatch(new RegExp(`create table if not exists\\s+${t}\\s*\\(`, "i"));
  });
});

describe("0007: every declared table enables RLS", () => {
  it.each(TABLES)("enables row level security on %s", (t: Table) => {
    expect(sql).toMatch(new RegExp(`alter table\\s+${t}\\s+enable row level security`, "i"));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Policy boundaries: owners can SELECT only their own rows; anonymous denied;
// writes have NO direct policy — they must go through the SECURITY DEFINER RPCs.
// ─────────────────────────────────────────────────────────────────────────────
describe("0007: policy boundaries", () => {
  it("model_versions is authenticated-read only (no anonymous)", () => {
    expect(sql).toMatch(/create policy\s+model_versions_read\s+on\s+model_versions[\s\S]*?for select using\s*\(\s*auth\.role\(\)\s*=\s*'authenticated'\s*\)/i);
  });

  it("model_runs.select restricted to user_id = auth.uid()", () => {
    expect(sql).toMatch(/create policy\s+model_runs_self_read\s+on\s+model_runs[\s\S]*?for select using\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i);
  });

  it("run_events.select restricted to user_id = auth.uid() (denormalized run-owner)", () => {
    expect(sql).toMatch(/create policy\s+run_events_self_read\s+on\s+run_events[\s\S]*?for select using\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i);
  });

  it("has NO write policy on any of the three tables (writes go through SECURITY DEFINER)", () => {
    const writeVerbs = ["for insert", "for update", "for delete", "for all"];
    for (const t of TABLES) {
      for (const verb of writeVerbs) {
        const re = new RegExp(`create policy[^;]*\\son\\s+${t}\\b[\\s\\S]*?${verb}`, "i");
        expect(sql).not.toMatch(re);
      }
    }
  });

  it("does NOT grant anon or public any privileges on the run tables", () => {
    for (const t of TABLES) {
      expect(sql).not.toMatch(new RegExp(`grant\\s+[^;]+\\son\\s+${t}\\b[^;]*to\\s+(?:anon|public)\\b`, "i"));
    }
  });

  it("revokes direct run-table mutations from browser roles", () => {
    for (const t of ["model_runs", "run_events"] as const) {
      expect(sql).toMatch(new RegExp(`revoke\\s+insert\\s*,\\s*update\\s*,\\s*delete\\s+on\\s+${t}\\s+from\\s+anon\\s*,\\s*authenticated`, "i"));
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Invariants: unique constraints, lifecycle, immutability, cursor indexes, FKs.
// ─────────────────────────────────────────────────────────────────────────────
describe("0007: unique + lifecycle invariants", () => {
  it("unique (model_id, version) on model_versions", () => {
    expect(sql).toMatch(/create unique index if not exists\s+model_versions_model_version_uidx[\s\S]*?on\s+model_versions\s*\(\s*model_id\s*,\s*version\s*\)/i);
  });

  it("one active version per (model_id, environment) via partial unique index", () => {
    expect(sql).toMatch(/create unique index if not exists\s+model_versions_one_active_uidx[\s\S]*?on\s+model_versions\s*\(\s*model_id\s*,\s*environment\s*\)\s*where\s+status\s*=\s*'active'/i);
  });

  it("idempotency_key uniqueness is scoped to (user_id, model_id, idempotency_key)", () => {
    expect(sql).toMatch(/create unique index if not exists\s+model_runs_idem_uidx[\s\S]*?on\s+model_runs\s*\(\s*user_id\s*,\s*model_id\s*,\s*idempotency_key\s*\)/i);
  });

  it("model_runs.status is constrained to the four lifecycle values", () => {
    expect(sql).toMatch(/status\s+text[\s\S]*?check\s*\(\s*status\s+in\s*\(\s*'pending'\s*,\s*'running'\s*,\s*'succeeded'\s*,\s*'failed'\s*\)\s*\)/i);
  });

  it("model_runs guard trigger fires BEFORE UPDATE and freezes every terminal row", () => {
    expect(sql).toMatch(/create trigger\s+model_runs_guard_trg\s+before update on model_runs/i);
    expect(sql).toMatch(/invalid status transition/i);
    expect(sql).toMatch(/terminal run rows are immutable/i);
  });

  it("requires the complete reproducibility envelope for succeeded rows", () => {
    const required = [
      "request_hash", "input_hash", "output_hash", "config_hash",
      "snapshot_set_hash", "provenance_hash", "execution_manifest_hash",
      "submitted_input", "effective_input", "defaults_applied",
      "input_schema_version", "result", "output_schema_version",
    ];
    for (const column of required) {
      expect(sql).toMatch(new RegExp(`status\\s*<>\\s*'succeeded'[\\s\\S]*?${column}\\s+is not null`, "i"));
    }
  });

  it("model_versions freezes released identity/hash on UPDATE", () => {
    expect(sql).toMatch(/create trigger\s+model_versions_freeze_release_trg\s+before update on model_versions/i);
    expect(sql).toMatch(/model_versions\.engine_artifact_digest is immutable/i);
  });

  it("run_events is append-only (UPDATE and DELETE forbidden)", () => {
    expect(sql).toMatch(/create trigger\s+run_events_append_only_trg\s+before update or delete on run_events/i);
    expect(sql).toMatch(/run_events is append-only/i);
  });

  it("stable owner cursor index on model_runs and run cursor index on run_events", () => {
    expect(sql).toMatch(/create index if not exists\s+model_runs_owner_cursor_idx[\s\S]*?on\s+model_runs\s*\(\s*user_id\s*,\s*created_at desc\s*,\s*id desc\s*\)/i);
    expect(sql).toMatch(/create index if not exists\s+run_events_run_cursor_idx[\s\S]*?on\s+run_events\s*\(\s*run_id\s*,\s*created_at\s*,\s*id\s*\)/i);
  });

  it("foreign keys wire runs → versions and events → runs/versions/users", () => {
    expect(sql).toMatch(/model_version_id\s+uuid not null references model_versions\(id\)/i);
    expect(sql).toMatch(/user_id\s+uuid not null references auth\.users\(id\)/i);
    expect(sql).toMatch(/run_id\s+uuid references model_runs\(id\)/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §8.2-§8.5 field coverage — the ADR-005 one-row fold must preserve every field.
// ─────────────────────────────────────────────────────────────────────────────
describe("0007: model_runs preserves every §8.2-§8.5 field", () => {
  const REQUIRED_COLUMNS = [
    // §8.2
    "id", "user_id", "model_version_id", "status", "idempotency_key",
    "request_hash", "input_hash", "output_hash", "config_hash",
    "snapshot_set_hash", "provenance_hash", "execution_manifest_hash",
    "replay_of_run_id", "replay_result", "provenance_status",
    "runtime_manifest", "error_code", "error_stage", "safe_error_message",
    "created_at", "started_at", "completed_at",
    // §8.3
    "submitted_input", "effective_input", "defaults_applied", "input_schema_version",
    // §8.4
    "result", "result_display_summary", "output_schema_version",
    // §8.5
    "effective_config",
  ] as const;

  it.each(REQUIRED_COLUMNS)("declares model_runs column: %s", (col: string) => {
    // Column declared inside the model_runs table (loose column-line regex).
    expect(sql).toMatch(new RegExp(`\\b${col}\\b\\s+[a-z]+`, "i"));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Atomic RPC shape: SECURITY DEFINER, callable only by service_role. The application
// server derives user_id from its verified session; browsers cannot supply evidence.
// ─────────────────────────────────────────────────────────────────────────────
describe("0007: atomic RPC record_model_run", () => {
  it("is SECURITY DEFINER with a locked search_path", () => {
    expect(sql).toMatch(/create or replace function\s+record_model_run\s*\([\s\S]*?\)\s+returns uuid[\s\S]*?security definer[\s\S]*?set search_path\s*=\s*''/i);
  });

  it("requires service_role and accepts the server-derived owner id", () => {
    expect(sql).toMatch(/p_user_id\s+uuid/i);
    expect(sql).toMatch(/auth\.role\(\)\s+is distinct from\s+'service_role'/i);
    expect(sql).toMatch(/record_model_run requires service_role/i);
  });

  it("resolves model_version_id server-side (never trusts a caller-supplied version)", () => {
    // There is no caller-selected model_version_id. p_expected_version is only a
    // compare-and-set guard and must match the active production row.
    const sig = sql.match(/create or replace function\s+record_model_run\s*\(([\s\S]*?)\)\s+returns uuid/i);
    expect(sig, "record_model_run signature must be present").toBeTruthy();
    const params = sig![1].toLowerCase();
    expect(params).not.toMatch(/p_model_version_id|p_version\b/);
    expect(params).toMatch(/p_expected_version\s+text/);
    expect(sql).toMatch(/select id into v_ver_id[\s\S]*?from (?:public\.)?model_versions[\s\S]*?version\s*=\s*p_expected_version[\s\S]*?status\s*=\s*'active'[\s\S]*?environment\s*=\s*'production'/i);
  });

  it("stamps timestamps with now() (never trusts caller-supplied time)", () => {
    const body = sql.match(/create or replace function\s+record_model_run[\s\S]*?end \$\$;/i);
    expect(body).toBeTruthy();
    const params = sql.match(/create or replace function\s+record_model_run\s*\(([\s\S]*?)\)/i)![1].toLowerCase();
    expect(params).not.toMatch(/p_created_at|p_completed_at|p_started_at/);
    expect(body![0]).toMatch(/now\(\)/);
  });

  it("execute is unavailable to browsers and granted only to service_role", () => {
    expect(sql).toMatch(/revoke execute on function record_model_run\([\s\S]*?\)\s*from public/i);
    expect(sql).toMatch(/revoke execute on function record_model_run\([\s\S]*?\)\s*from anon\s*,\s*authenticated/i);
    expect(sql).toMatch(/grant execute on function record_model_run\([\s\S]*?\)\s*to service_role/i);
  });

  it("only issues terminal writes (status must be succeeded|failed)", () => {
    expect(sql).toMatch(/p_status must be succeeded\|failed/);
  });

  it("is race-safe and rejects idempotency-key reuse with a changed request", () => {
    expect(sql).toMatch(/on conflict\s*\(\s*user_id\s*,\s*model_id\s*,\s*idempotency_key\s*\)\s*do nothing/i);
    expect(sql).toMatch(/IDEMPOTENCY_CONFLICT/i);
    expect(sql).toMatch(/v_existing_request_hash\s+is distinct from\s+p_request_hash/i);
  });

  it("cannot link a replay to another owner's run", () => {
    expect(sql).toMatch(/replay_of_run_id does not belong to the requested owner\/model/i);
  });

  it("removes the weaker pre-version-guard RPC overload", () => {
    expect(sql).toMatch(/drop function if exists record_model_run\(uuid,text,text,text,jsonb,jsonb,jsonb,jsonb,/i);
  });
});

describe("0007: server-mediated admin read admin_read_run", () => {
  it("is SECURITY DEFINER, checks role='admin', and REQUIRES a non-empty allowlisted purpose_code", () => {
    expect(sql).toMatch(/create or replace function\s+admin_read_run[\s\S]*?security definer[\s\S]*?set search_path\s*=\s*''/i);
    expect(sql).toMatch(/auth\.role\(\)\s+is distinct from\s+'service_role'/i);
    expect(sql).toMatch(/select role into v_role from (?:public\.)?profiles where id = p_actor_user_id/i);
    expect(sql).toMatch(/purpose_code required/i);
    expect(sql).toMatch(/p_purpose_code not in \([\s\S]*?'owner_data_inspection'[\s\S]*?'reproducibility_audit'/i);
  });

  it("atomically appends an audit event (run_events insert inside the RPC body)", () => {
    const body = sql.match(/create or replace function\s+admin_read_run[\s\S]*?end \$\$;/i);
    expect(body).toBeTruthy();
    expect(body![0]).toMatch(/insert into (?:public\.)?run_events[\s\S]*?event_type[\s\S]*?admin\.run_read/i);
  });

  it("cross-owner reads are only possible through this RPC — no admin SELECT policy exists", () => {
    // Scan each `create policy … on model_runs …;` statement in isolation (semicolon-bounded)
    // to prove none of them admits an admin/role bypass path.
    const policies = sql.match(/create policy[^;]+on\s+model_runs\b[^;]+;/gi) ?? [];
    expect(policies.length, "at least one policy on model_runs must exist").toBeGreaterThan(0);
    for (const stmt of policies) {
      expect(stmt).not.toMatch(/is_admin\(\)/i);
      expect(stmt).not.toMatch(/role\s*=\s*'admin'/i);
    }
  });

  it("is not callable by anon/authenticated clients", () => {
    expect(sql).toMatch(/revoke execute on function admin_read_run\([\s\S]*?\) from anon\s*,\s*authenticated/i);
    expect(sql).toMatch(/grant\s+execute on function admin_read_run\([\s\S]*?\) to service_role/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Seeds — releases manifest rows, no formula/source leakage (new versions only via additive migrations).
// ─────────────────────────────────────────────────────────────────────────────
describe("0007 seeds the published five rows; later releases arrive only via additive migrations", () => {
  it("each ('modelId','version',…) tuple is seeded by 0007 or its own additive migration, with matching digest", () => {
    // WP-29 发布后 releases.json 含 9 行：0007 首发五行（含 blth-dcf 1.0.0 原始
    // digest），blth-dcf 1.1.0 只由 0011_additive 引入，valuation-model-core 0.9.0
    // 只由 0012_additive 引入，0.10.0 只由 0013_additive 引入，cxmt-double-band
    // 1.0.0 只由 0014_additive 引入（0007 字节稳定，绝不就地改写；retired 行保留
    // 历史 digest/sourceCommitSha，由各自首发迁移承载）。
    expect(releases.releases).toHaveLength(9);
    const additive = (file: string) =>
      readFileSync(resolve(__dirname, "../../supabase/migrations", file), "utf8");
    const m11 = additive("0011_blth_dcf_1_1_0.sql");
    const m12 = additive("0012_valuation_model_core_0_9_0.sql");
    const m13 = additive("0013_valuation_model_core_0_10_0.sql");
    const m14 = additive("0014_cxmt_double_band_1_0_0.sql");
    for (const r of releases.releases) {
      const isBlth11 = r.modelId === "blth-dcf" && r.version === "1.1.0";
      const isCore09 = r.modelId === "valuation-model-core" && r.version === "0.9.0";
      const isCore10 = r.modelId === "valuation-model-core" && r.version === "0.10.0";
      const isCxmt10 = r.modelId === "cxmt-double-band" && r.version === "1.0.0";
      const seedSql = isBlth11 ? m11 : isCore09 ? m12 : isCore10 ? m13 : isCxmt10 ? m14 : sql;
      const re = new RegExp(`\\(\\s*'${r.modelId}'\\s*,\\s*'${r.version}'\\s*,`, "i");
      expect(seedSql).toMatch(re);
      // And carries the correct engineArtifactDigest + sourceCommitSha.
      expect(seedSql).toContain(r.engineArtifactDigest);
      expect(seedSql).toContain(r.sourceCommitSha);
      if (isBlth11 || isCore09 || isCore10 || isCxmt10) expect(sql).not.toContain(r.engineArtifactDigest);
    }
    // 0007 的 blth 1.0.0 仍为首发 digest（不可变）。
    expect(sql).toContain("sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943");
  });

  it("seed is on-conflict-no-op (idempotent re-run safe)", () => {
    expect(sql).toMatch(/on conflict\s*\(\s*model_id\s*,\s*version\s*\)\s*do nothing/i);
  });

  it("seed does NOT smuggle formula/compute/defaults source into definition_manifest", () => {
    // Grab the seed VALUES block and prove it contains no executable-source signatures.
    // We look for concrete leakage shapes (TS/JS syntax, formula operators) — not English
    // words like "promote" that legitimately appear in changelog prose.
    const insertBlock = sql.match(/insert into model_versions[\s\S]*?on conflict[^;]*;/i);
    expect(insertBlock).toBeTruthy();
    const body = insertBlock![0];
    const banned = [
      /\bfunction\s*\(/,        // JS/TS function literal
      /=>\s*[{(]/,              // arrow function
      /\bconst\s+\w+\s*=/,      // TS const declaration
      /\blet\s+\w+\s*=/,        // TS let declaration
      /\breturn\s+\w[\w.$]*;/,  // TS return statement (with terminator)
      /\bxirr\s*\(/i,           // finance primitive
      /\bhurdles\s*[:=]\s*\[/i, // formula array literal
      /\bpromotes\s*[:=]\s*\[/i,// formula array literal
      /\bdefaults\s*[:=]\s*\{/i,// defaults object literal
    ];
    for (const re of banned) {
      expect(body).not.toMatch(re);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Retention comments — declarative metadata only (no scheduled deletion).
// ─────────────────────────────────────────────────────────────────────────────
describe("0007: retention policy metadata", () => {
  it("run/artifact evidence retention is 365 days (comment on model_runs)", () => {
    expect(sql).toMatch(/comment on table model_runs is[\s\S]*?365 days/i);
    expect(sql).toMatch(/comment on table run_events is[\s\S]*?365 days/i);
  });

  it("idempotency key retention window is 30 days (comment on column)", () => {
    expect(sql).toMatch(/comment on column model_runs\.idempotency_key is[\s\S]*?30 days/i);
  });

  it("declares that no automatic deletion happens in this migration", () => {
    expect(sql).toMatch(/no automatic deletion/i);
  });

  it("migration itself performs no destructive deletion of run history", () => {
    // DROP is only allowed on our own triggers/constraints as part of the idempotent
    // create-or-replace ceremony — never on any table or run/event data.
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/truncate/i);
    expect(sql).not.toMatch(/delete from (model_runs|run_events|model_versions)/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Compensation / rehearsal file — forward-only, ISOLATED envs only, no DROP.
// ─────────────────────────────────────────────────────────────────────────────
describe("0007 rehearsal: forward-only compensation", () => {
  it("carries an explicit ISOLATED/LOCAL-ONLY banner", () => {
    expect(rehearsal).toMatch(/ISOLATED\s*\/\s*LOCAL ENVIRONMENTS ONLY/i);
    expect(rehearsal).toMatch(/NEVER RUN IN PRODUCTION/i);
  });

  it("contains no DROP / TRUNCATE / DELETE FROM statements", () => {
    expect(rehearsal).not.toMatch(/drop\s+table/i);
    expect(rehearsal).not.toMatch(/drop\s+function/i);
    expect(rehearsal).not.toMatch(/drop\s+policy/i);
    expect(rehearsal).not.toMatch(/drop\s+trigger/i);
    expect(rehearsal).not.toMatch(/truncate/i);
    expect(rehearsal).not.toMatch(/delete\s+from/i);
  });

  it("neutralizes service-only RPC execute grants (revokes) rather than dropping them", () => {
    expect(rehearsal).toMatch(/revoke execute on function record_model_run[\s\S]*?from service_role/i);
    expect(rehearsal).toMatch(/revoke execute on function admin_read_run[\s\S]*?from service_role/i);
  });

  it("does not mutate release status, so replay metadata remains truthful", () => {
    expect(rehearsal).not.toMatch(/update\s+model_versions/i);
  });

  it("appends a rehearsal marker event (append-only, no mutation of prior events)", () => {
    expect(rehearsal).toMatch(/insert into run_events[\s\S]*?rehearsal\.compensation_applied/i);
  });
});
