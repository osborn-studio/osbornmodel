// WP-23（第二轮修复）：migration 0013 的 SQL 契约测试。
// 不止字符串断言：提取 0013 guard 中的 `existing.<col> is distinct from <literal>`
// 谓词并在模拟行上**求值**（含 NULL 与冲突值两类 fail-closed 路径），证明
// null-safe 语义真实成立，而不是只存在文本。

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getActiveRelease, getRelease } from "@/lib/engine/versions";
import { digestModel, modelFiles } from "./support/engineDigest";

const sql = readFileSync(resolve(__dirname, "../supabase/migrations/0013_valuation_model_core_0_10_0.sql"), "utf8");

/** SQL 字面量 → JS 值（字符串 / timestamptz / jsonb_build_object / sha256 文本）。 */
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
    // 朴素解析 jsonb_build_object(...)：键值交替的单引号字符串 / 整数字面量 /
    // 嵌套 jsonb_build_object —— 对本迁移的固定形状足够（求值语义，非完整 SQL）。
    const inner = text.slice("jsonb_build_object".length).trim();
    return evalKvList(inner);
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

/** 从 Step-1 immutability guard 提取谓词（`is distinct from` 的右值为期望字面量）。 */
function extractGuardPredicates(): Predicate[] {
  const step1 = sql.slice(sql.indexOf("Step 1"), sql.indexOf("Step 2"));
  const guardBody = step1.slice(step1.indexOf("if existing.environment"), step1.indexOf("0013 immutability guard"));
  // 谓词以 `or` 连接、以 then 结束：按顶层 or 分段，每段一个 `existing.col is distinct from <literal>`。
  const chunks = guardBody.split(/\n\s+or\s+/).map((c) => c.trim());
  const predicates: Predicate[] = [];
  for (const chunk of chunks) {
    // 谓词段在 `then` 前结束（raise 语句不属于字面量）。
    const clause = chunk.split(/\n\s*then\s/)[0].replace(/^if\s+/, "");
    const match = clause.match(/^existing\.(\w+)\s+is distinct from\s+([\s\S]+)$/);
    if (!match) throw new Error(`unparseable guard predicate: ${chunk}`);
    predicates.push({ column: match[1], expected: evalLiteral(match[2]) });
  }
  return predicates;
}

/** SQL `IS DISTINCT FROM` 语义：NULL 与任何值（含 NULL）比较均为“不同”。 */
function isDistinctFrom(a: unknown, b: unknown): boolean {
  if (a === null || b === null) return a !== b; // null is distinct from null → false；null vs 值 → true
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

/** 对模拟的 model_versions 行求值整个 guard（全部谓词都不“不同”才放行）。 */
function guardPasses(row: Record<string, unknown>): boolean {
  return extractGuardPredicates().every((p) => !isDistinctFrom(row[p.column], p.expected));
}

describe("migration 0013 — SQL 契约（可执行求值，非仅字符串断言）", () => {
  const predicates = extractGuardPredicates();

  it("guard 覆盖全部不可变字段（含 released_at / changelog / definition_manifest）", () => {
    expect(predicates.map((p) => p.column).sort()).toEqual([
      "changelog",
      "definition_manifest",
      "engine_artifact_digest",
      "environment",
      "input_schema_version",
      "output_schema_version",
      "released_at",
      "shared_engine_digest",
      "source_commit_sha",
    ]);
  });

  it("guard 期望值与 releases.json / 0012 首发身份一致（跨文件单一来源）", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected])) as Record<string, unknown>;
    const retired = getRelease("valuation-model-core", "0.9.0")!;
    expect(byColumn.environment).toBe("production");
    expect(byColumn.input_schema_version).toBe("1.0.0");
    expect(byColumn.output_schema_version).toBe("1.0.0");
    expect(byColumn.engine_artifact_digest).toBe(retired.engineArtifactDigest);
    expect(byColumn.shared_engine_digest).toBe(retired.sharedEngineDigest);
    expect(byColumn.source_commit_sha).toBe(retired.sourceCommitSha);
    expect(byColumn.released_at).toBe("2026-08-20T00:00:00Z");
    expect(String(byColumn.changelog)).toContain("Initial characterization release (0.9.0)");
    expect(byColumn.definition_manifest).toEqual({
      schema: "osbornmodel.releases.v1",
      verificationMaturity: { characterization: 11, excel_verified: 0, invariant_only: 0, uncovered: 0 },
    });
  });

  it("精确匹配的 0.9.0 行（0012 首发形状）通过 guard → 允许 retire 并发布 0.10.0", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected]));
    expect(guardPasses({ ...byColumn, status: "active" })).toBe(true);
  });

  it("任一不可变字段为 NULL（含 released_at / changelog / definition_manifest）→ guard fail-closed", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected]));
    for (const column of predicates.map((p) => p.column)) {
      expect(guardPasses({ ...byColumn, [column]: null }), column).toBe(false);
    }
  });

  it("任一不可变字段为冲突值（含 JSONB 键差异 / 时间戳差异 / digest 差异）→ guard fail-closed", () => {
    const byColumn = Object.fromEntries(predicates.map((p) => [p.column, p.expected]));
    // digest 被改写
    expect(guardPasses({ ...byColumn, engine_artifact_digest: "sha256:" + "f".repeat(64) })).toBe(false);
    // 注意：0.10.0 发布后共享引擎摘要回到历史值 6624…（与 0.9.0 行相同），
    // 因此冲突值必须用一个确定不同的摘要（而非 active 行摘要）来证明 null-safe 拒绝。
    expect(guardPasses({ ...byColumn, shared_engine_digest: "sha256:" + "f".repeat(64) })).toBe(false);
    // released_at 不同（NULL-safe 语义同时覆盖）
    expect(guardPasses({ ...byColumn, released_at: "2026-08-21T00:00:00Z" })).toBe(false);
    // changelog 被改写（freeze trigger 允许 changelog 变更，但 0013 拒绝差异）
    expect(guardPasses({ ...byColumn, changelog: "rewritten" })).toBe(false);
    // definition_manifest：verificationMaturity 计数不同 / schema 键不同
    expect(guardPasses({
      ...byColumn,
      definition_manifest: { schema: "osbornmodel.releases.v1", verificationMaturity: { characterization: 11, excel_verified: 0, invariant_only: 0, uncovered: 1 } },
    })).toBe(false);
    expect(guardPasses({
      ...byColumn,
      definition_manifest: { verificationMaturity: { characterization: 11, excel_verified: 0, invariant_only: 0, uncovered: 0 } },
    })).toBe(false);
    // schema 版本 / 环境 / commit 冲突
    expect(guardPasses({ ...byColumn, input_schema_version: "1.1.0" })).toBe(false);
    expect(guardPasses({ ...byColumn, environment: "staging" })).toBe(false);
    expect(guardPasses({ ...byColumn, source_commit_sha: "0".repeat(40) })).toBe(false);
  });

  it("retire 只在 guard 通过后执行且仅当 status='active'（SQL 顺序与条件断言）", () => {
    const guardIdx = sql.indexOf("0013 immutability guard");
    const retireIdx = sql.indexOf("set status = 'retired'");
    const insertIdx = sql.indexOf("'valuation-model-core', '0.10.0'");
    expect(guardIdx).toBeGreaterThan(-1);
    expect(retireIdx).toBeGreaterThan(guardIdx);
    expect(insertIdx).toBeGreaterThan(retireIdx);
    expect(sql).toMatch(/update public\.model_versions\s+set status = 'retired'\s+where model_id = 'valuation-model-core' and version = '0\.9\.0' and status = 'active';/);
  });

  it("0.9.0 行缺失 → fail-closed（不发布 0.10.0）", () => {
    expect(sql).toMatch(/row missing \(seeded by 0012\)/);
  });
});

describe("migration 0013 — 0.10.0 新行常量与 releases.json / 活文件摘要单一来源（blocker D）", () => {
  it("老行 source_commit_sha 即 8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f（无 typo）", () => {
    expect(sql).toContain("existing.source_commit_sha is distinct from '8a93e3afc9fcf5098e223f7e41d6a1fc8d1ea10f'");
  });

  it("0.10.0 种子行的 digest / sourceCommitSha / changelog / manifest 与 releases.json 完全一致", () => {
    const active = getActiveRelease("valuation-model-core")!;
    expect(active.version).toBe("0.10.0");
    expect(sql).toContain(`'${active.engineArtifactDigest}'`);
    expect(sql).toContain(`'${active.sharedEngineDigest}'`);
    // sourceCommitSha = 完整 4dfb1a2 commit（包含 0.10 引擎/审计实现），非 d0ce623。
    expect(active.sourceCommitSha).toBe("4dfb1a21d7c4601d4a047c82b50d2cc0dc30a3a9");
    expect(sql).toContain(`'${active.sourceCommitSha}'`);
    // changelog：SQL 字面量（'' 转义还原后）与清单逐字相等（种子 + postcondition 两处）。
    const literals = sql.match(/'(?:Genuine three-statement release)(?:[^']|'')*'/g) ?? [];
    expect(literals.length).toBe(2);
    for (const lit of literals) {
      expect(lit.slice(1, -1).replaceAll("''", "'")).toBe(active.changelog);
    }
    expect(sql).toContain("'characterization', 9, 'invariant_only', 4, 'uncovered', 0");
  });

  it("0.10.0 digest 常量 = 活文件全闭包重算（含 text-fields.ts，独立复审 blocker）且 SQL 中无旧值残留", async () => {
    const active = getActiveRelease("valuation-model-core")!;
    // 闭包成员资格在迁移测试中也成立：生产执行的 text-fields.ts 参与摘要。
    expect(modelFiles("valuation-model-core")).toContain("lib/engine/text-fields.ts");
    // releases.json 的 digest 与活文件重算一致（同一来源驱动 SQL 常量）。
    expect(await digestModel("valuation-model-core")).toBe(active.engineArtifactDigest);
    // SQL 两处 digest 常量（种子 + postcondition）与该值逐字一致。
    expect((sql.match(new RegExp(active.engineArtifactDigest.replace(/[.:]/g, "\\$&"), "g")) ?? []).length).toBe(2);
    // 旧 digest（未含 text-fields.ts 的闭包）不得残留在迁移或清单中。
    expect(sql).not.toContain("247d9caf75c3d183c9dc9fc7bf362fc12e9aaf4eea631d52461d72dce01fe6a6");
  });

  it("postcondition 对新行全部不可变字段做 null-safe 比对（含 source_commit_sha / released_at / changelog / definition_manifest）", () => {
    const step4 = sql.slice(sql.indexOf("Step 4"));
    for (const column of [
      "v010.environment",
      "v010.status",
      "v010.input_schema_version",
      "v010.output_schema_version",
      "v010.engine_artifact_digest",
      "v010.shared_engine_digest",
      "v010.source_commit_sha",
      "v010.released_at",
      "v010.changelog",
      "v010.definition_manifest",
    ]) {
      expect(step4, column).toMatch(new RegExp(`${column}\\s+is distinct from`));
    }
    expect(step4).toMatch(/row missing after insert/);
  });
});
