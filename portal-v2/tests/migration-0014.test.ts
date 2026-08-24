// WP-29：migration 0014 的 SQL 契约测试。
// 不止字符串断言：提取 0014 postcondition guard 中的
// `v100.<col> is distinct from <literal>` 谓词并在模拟行上**求值**
// （含 NULL 与冲突值两类 fail-closed 路径），证明 null-safe 语义真实成立；
// 同时证明种子行与 releases.json 完全等价（跨文件单一来源）且幂等。

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { getActiveRelease } from "@/lib/engine/versions";
import { digestModel, modelFiles } from "./support/engineDigest";

const sql = readFileSync(resolve(__dirname, "../supabase/migrations/0014_cxmt_double_band_1_0_0.sql"), "utf8");

/** SQL 字面量 → JS 值（字符串 / timestamptz / jsonb_build_object）。 */
function evalLiteral(raw: string): unknown {
  const text = raw.trim();
  if (text.startsWith("'") && text.endsWith("'::timestamptz")) {
    return text.slice(1, -"'::timestamptz".length);
  }
  if (text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1).replaceAll("''", "'");
  }
  if (text === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (text.startsWith("jsonb_build_object")) {
    return evalKvList(text.slice("jsonb_build_object".length).trim());
  }
  throw new Error(`unsupported literal: ${raw}`);
}

function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = false;
  let current = "";
  for (const ch of s) {
    if (ch === "'" && !quote) { quote = true; current += ch; continue; }
    if (ch === "'" && quote) { quote = false; current += ch; continue; }
    if (quote) { current += ch; continue; }
    if (ch === "(") { depth += 1; current += ch; continue; }
    if (ch === ")") { depth -= 1; current += ch; continue; }
    if (ch === "," && depth === 0) { parts.push(current); current = ""; continue; }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function evalKvList(s: string): Record<string, unknown> {
  const inner = s.replace(/^\(/, "").replace(/\)$/, "");
  const parts = splitTopLevel(inner);
  const out: Record<string, unknown> = {};
  for (let i = 0; i < parts.length; i += 2) {
    const key = evalLiteral(parts[i]) as string;
    const value = parts[i + 1];
    out[key] = value.startsWith("jsonb_build_object") ? evalKvList(value.slice("jsonb_build_object".length).trim()) : evalLiteral(value);
  }
  return out;
}

interface Predicate {
  column: string;
  expected: unknown;
}

/** 从 Step-2 postcondition guard 提取谓词（`is distinct from` 右值为期望字面量）。 */
function extractGuardPredicates(): Predicate[] {
  const step2 = sql.slice(sql.indexOf("Step 2"));
  const guardBody = step2.slice(step2.indexOf("if v100.model_id is distinct from"), step2.indexOf("0014 postcondition guard"));
  const chunks = guardBody.split(/\n\s+or\s+/).map((c) => c.trim());
  const predicates: Predicate[] = [];
  for (const chunk of chunks) {
    const clause = chunk.split(/\n\s*then\s/)[0];
    const match = clause.replace(/^if\s+/, "").match(/^v100\.(\w+)\s+is distinct from\s+([\s\S]+)$/);
    if (!match) throw new Error(`unparseable guard predicate: ${chunk}`);
    predicates.push({ column: match[1], expected: evalLiteral(match[2]) });
  }
  return predicates;
}

/** SQL `IS DISTINCT FROM` 语义：NULL 与任何值（含 NULL）比较均为“不同”。 */
function isDistinctFrom(a: unknown, b: unknown): boolean {
  if (a === null || b === null) return a !== b;
  return !Object.is(normalize(a), normalize(b));
}

function normalize(v: unknown): unknown {
  return typeof v === "object" && v !== null ? JSON.stringify(sortDeep(v)) : v;
}

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (typeof v === "object" && v !== null) {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]));
  }
  return v;
}

/** 对模拟的 model_versions 行求值整个 postcondition guard（全部谓词都不“不同”才放行）。 */
function guardPasses(row: Record<string, unknown>): boolean {
  return extractGuardPredicates().every((p) => !isDistinctFrom(row[p.column], p.expected));
}

describe("migration 0014 — SQL 契约（可执行求值，非仅字符串断言）", () => {
  const predicates = extractGuardPredicates();

  it("postcondition 覆盖全部不可变身份字段 + status/environment/schema/digests/SHA/时间/清单", () => {
    expect(predicates).toHaveLength(12);
    expect(predicates.map((p) => p.column).sort()).toEqual([
      "changelog",
      "definition_manifest",
      "engine_artifact_digest",
      "environment",
      "input_schema_version",
      "model_id",
      "output_schema_version",
      "released_at",
      "shared_engine_digest",
      "source_commit_sha",
      "status",
      "version",
    ]);
  });

  it("postcondition 期望值与 releases.json active 行完全一致（跨文件单一来源）", () => {
    const active = getActiveRelease("cxmt-double-band")!;
    expect(active.version).toBe("1.0.0");
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected])) as Record<string, unknown>;
    expect(byColumn.model_id).toBe("cxmt-double-band");
    expect(byColumn.model_id).toBe(active.modelId);
    expect(byColumn.version).toBe("1.0.0");
    expect(byColumn.version).toBe(active.version);
    expect(byColumn.environment).toBe("production");
    expect(byColumn.status).toBe("active");
    expect(byColumn.input_schema_version).toBe("1.0.0");
    expect(byColumn.output_schema_version).toBe("1.0.0");
    expect(byColumn.engine_artifact_digest).toBe(active.engineArtifactDigest);
    expect(byColumn.shared_engine_digest).toBe(active.sharedEngineDigest);
    expect(byColumn.source_commit_sha).toBe(active.sourceCommitSha);
    expect(byColumn.source_commit_sha).toBe("fa1c97de31488137555fe23a4c443789bfb8d806");
    expect(byColumn.released_at).toBe("2026-08-21T00:00:00Z");
    expect(String(byColumn.changelog)).toBe(active.changelog);
    expect(byColumn.definition_manifest).toEqual({
      schema: "osbornmodel.releases.v1",
      verificationMaturity: active.verificationMaturity,
    });
  });

  it("精确匹配的 1.0.0 行（种子形状）通过 postcondition guard", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected]));
    expect(guardPasses(byColumn)).toBe(true);
  });

  it("任一不可变字段为 NULL（含 released_at / changelog / definition_manifest / status）→ fail-closed", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected]));
    for (const column of predicates.map((p) => p.column)) {
      expect(guardPasses({ ...byColumn, [column]: null }), column).toBe(false);
    }
  });

  it("任一不可变字段为冲突值（digest / SHA / 时间戳 / JSONB 键差异 / status）→ fail-closed", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected]));
    expect(guardPasses({ ...byColumn, model_id: "cxmt-double-bands" })).toBe(false);
    expect(guardPasses({ ...byColumn, model_id: "valuation-model-core" })).toBe(false);
    expect(guardPasses({ ...byColumn, version: "1.0.1" })).toBe(false);
    expect(guardPasses({ ...byColumn, version: "0.9.0" })).toBe(false);
    expect(guardPasses({ ...byColumn, engine_artifact_digest: "sha256:" + "f".repeat(64) })).toBe(false);
    expect(guardPasses({ ...byColumn, shared_engine_digest: "sha256:" + "f".repeat(64) })).toBe(false);
    expect(guardPasses({ ...byColumn, source_commit_sha: "0".repeat(40) })).toBe(false);
    expect(guardPasses({ ...byColumn, released_at: "2026-08-20T00:00:00Z" })).toBe(false);
    expect(guardPasses({ ...byColumn, changelog: "rewritten" })).toBe(false);
    expect(guardPasses({ ...byColumn, status: "retired" })).toBe(false);
    expect(guardPasses({ ...byColumn, environment: "staging" })).toBe(false);
    expect(guardPasses({ ...byColumn, input_schema_version: "1.1.0" })).toBe(false);
    expect(guardPasses({
      ...byColumn,
      definition_manifest: { schema: "osbornmodel.releases.v1", verificationMaturity: { excel_verified: 0, characterization: 8, invariant_only: 2, uncovered: 1 } },
    })).toBe(false);
    expect(guardPasses({
      ...byColumn,
      definition_manifest: { verificationMaturity: { excel_verified: 0, characterization: 8, invariant_only: 2, uncovered: 0 } },
    })).toBe(false);
  });

  it("幂等：insert 使用 on conflict (model_id, version) do nothing，绝无 do update / drop / alter", () => {
    expect(sql).toMatch(/on conflict \(model_id, version\) do nothing/i);
    expect(sql).not.toMatch(/on conflict[\s\S]*?do update/i);
    expect(sql).not.toMatch(/drop\s+(table|column|function)|alter\s+table/i);
    // 只插入本迁移自己的新行——绝无 retire/update 既有行的语句。
    expect(sql).not.toMatch(/update public\.model_versions/i);
    expect(sql).not.toMatch(/set status/i);
  });

  it("行缺失（插入未生效）→ fail-closed", () => {
    expect(sql).toMatch(/row missing after insert/);
  });

  it("种子 changelog 字面量与 releases.json 逐字相等（'' 转义还原；种子 + postcondition 两处）", () => {
    const active = getActiveRelease("cxmt-double-band")!;
    const literals = sql.match(/'(?:Initial versioned release \(1\.0\.0, WP-29\))(?:[^']|'')*'/g) ?? [];
    expect(literals.length).toBe(2);
    for (const lit of literals) {
      expect(lit.slice(1, -1).replaceAll("''", "'")).toBe(active.changelog);
    }
  });

  it("digest 常量 = 活文件全闭包重算（含 model.ts / audit.ts / hash.ts），SQL 中恰两处", async () => {
    const active = getActiveRelease("cxmt-double-band")!;
    // 闭包成员资格：全部 CXMT 生产模块（含适配器 model.ts）参与摘要。
    expect(modelFiles("cxmt-double-band").sort()).toEqual([
      "lib/engine/models/cxmt-double-band/audit.ts",
      "lib/engine/models/cxmt-double-band/compute.ts",
      "lib/engine/models/cxmt-double-band/defaults.ts",
      "lib/engine/models/cxmt-double-band/definition.ts",
      "lib/engine/models/cxmt-double-band/hash.ts",
      "lib/engine/models/cxmt-double-band/index.ts",
      "lib/engine/models/cxmt-double-band/model.ts",
      "lib/engine/models/cxmt-double-band/validation.ts",
    ]);
    expect(await digestModel("cxmt-double-band")).toBe(active.engineArtifactDigest);
    expect((sql.match(new RegExp(active.engineArtifactDigest.replace(/[.:]/g, "\\$&"), "g")) ?? []).length).toBe(2);
    expect(sql).toContain(active.sharedEngineDigest);
  });

  it("只插入 cxmt-double-band@1.0.0 一行；历史迁移 0001-0013 不含 cxmt 版本行", () => {
    expect(sql).toContain("'cxmt-double-band', '1.0.0', 'production', 'active'");
    const inserts = sql.match(/insert into public\.model_versions[\s\S]*?values\s*\(/gi) ?? [];
    expect(inserts.length).toBe(1);
    const migrationsDir = resolve(__dirname, "../supabase/migrations");
    for (const name of readdirMigrations(migrationsDir)) {
      if (name >= "0014") continue;
      expect(readFileSync(resolve(migrationsDir, name), "utf8"), name).not.toMatch(/cxmt-double-band/, );
    }
  });
});

function readdirMigrations(dir: string): string[] {
  return readdirSync(dir).filter((f) => f.endsWith(".sql"));
}
