// 复审修复 Fix-1：已发布迁移 0007-0010 必须字节稳定；新 release 只能走 additive 迁移。
// 断言 0007 中 blth-dcf 1.0.0 的 seed digest 是首发原值（WP-28 曾就地改写为审计层
// digest，已回滚），且 0011 以新增行 + retire 的方式引入 1.1.0，不改写 1.0.0 身份。

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getActiveRelease, getRelease } from "@/lib/engine/versions";

const migrationsDir = resolve(__dirname, "../supabase/migrations");

function migration(name: string): string {
  return readFileSync(resolve(migrationsDir, name), "utf8");
}

const ORIGINAL_1_0_0_DIGEST = "sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943";
// WP-28 曾错误写入 0007 的 digest（复审回滚目标值，必须不再出现在任何迁移里）。
const MUTATED_DIGEST = "sha256:0eb7fb8571f3a14b5f46868f1f71163f5d596ebead002075ccc7d1519599d082";

describe("migration immutability", () => {
  it("0007 的 blth-dcf 1.0.0 seed 保持首发 digest，未被就地改写", () => {
    const m7 = migration("0007_model_runs.sql");
    expect(m7).toContain(ORIGINAL_1_0_0_DIGEST);
    expect(m7).not.toContain(MUTATED_DIGEST);
  });

  it("0007-0010 均不包含 1.1.0 的引入语句（历史迁移不含事后版本改写）", () => {
    for (const name of [
      "0007_model_runs.sql",
      "0008_model_runs_expected_version.sql",
      "0009_model_run_history_replay.sql",
      "0010_model_run_skill_context.sql",
    ]) {
      expect(migration(name)).not.toMatch(/blth-dcf',\s*'1\.1\.0/);
    }
  });

  it("0011 是 additive：新增 1.1.0 active 行 + retire 1.0.0，不 drop/alter 既有列或函数签名", () => {
    const m11 = migration("0011_blth_dcf_1_1_0.sql");
    expect(m11).toContain("'blth-dcf', '1.1.0', 'production', 'active'");
    expect(m11).toMatch(/set status = 'retired'/);
    expect(m11).not.toMatch(/drop\s+(table|column|function)/i);
    // 1.1.0 digest 与清单 active release 一致（跨文件单一来源校验）。
    expect(m11).toContain(getActiveRelease("blth-dcf")!.engineArtifactDigest);
    expect(m11).toContain(ORIGINAL_1_0_0_DIGEST); // 不可变守卫引用首发值
  });

  it("releases.json 与迁移一致：1.0.0 digest 相同、1.1.0 digest 相同", () => {
    expect(getRelease("blth-dcf", "1.0.0")!.engineArtifactDigest).toBe(ORIGINAL_1_0_0_DIGEST);
    const m11 = migration("0011_blth_dcf_1_1_0.sql");
    expect(m11).toContain(getRelease("blth-dcf", "1.0.0")!.engineArtifactDigest);
  });

  it("0012 是 additive：只新增 valuation-model-core@0.9.0 active 行，digest 与清单一致，不改写既有迁移", () => {
    const m12 = migration("0012_valuation_model_core_0_9_0.sql");
    expect(m12).toContain("'valuation-model-core', '0.9.0', 'production', 'active'");
    // 0.10.0 发布后 0.9.0 为 retired：0012 引用的是历史首发身份（retired 行保留原 digest）。
    expect(m12).toContain(getRelease("valuation-model-core", "0.9.0")!.engineArtifactDigest);
    expect(m12).not.toMatch(/drop\s+(table|column|function)|alter\s+table/i);
    // 历史迁移不包含事后引入 core 版本行的语句。
    for (const name of [
      "0007_model_runs.sql",
      "0008_model_runs_expected_version.sql",
      "0009_model_run_history_replay.sql",
      "0010_model_run_skill_context.sql",
      "0011_blth_dcf_1_1_0.sql",
    ]) {
      expect(migration(name)).not.toMatch(/valuation-model-core/, );
    }
    // 0012 也不包含 0.10.0 的引入语句（新版本只经 0013 additive 发布）。
    expect(m12).not.toMatch(/'0\.10\.0'/);
  });

  it("0012 不可变（WP-23 复审修复）：已存在的 (model_id,version) 行绝不改写 —— do nothing + 相等性守卫 fail-closed", () => {
    const m12 = migration("0012_valuation_model_core_0_9_0.sql");
    // 任何 on conflict 目标都不允许 update/rewrite 既有行。
    expect(m12).not.toMatch(/on conflict[\s\S]*?do update/i);
    expect(m12).toMatch(/on conflict \(model_id, version\) do nothing/i);
    // 相等性守卫：存在但身份不符（环境/digest/schema/commit）必须 raise，fail closed。
    expect(m12).toMatch(/raise exception '0012 immutability guard/i);
    for (const column of [
      "existing.environment",
      "existing.status",
      "existing.engine_artifact_digest",
      "existing.shared_engine_digest",
      "existing.input_schema_version",
      "existing.output_schema_version",
      "existing.source_commit_sha",
    ]) {
      expect(m12).toContain(column);
    }
    // 守卫引用的 digest 与清单 0.9.0（retired，历史身份）一致（跨文件单一来源）。
    expect(m12).toContain(getRelease("valuation-model-core", "0.9.0")!.engineArtifactDigest);
    expect(m12).toContain(getRelease("valuation-model-core", "0.9.0")!.sharedEngineDigest);
    // 行缺失（插入未生效）同样 fail closed。
    expect(m12).toMatch(/row missing after insert/i);
  });

  it("0013 是 additive：验证 0.9.0 行（null-safe）→ retire → 新增 0.10.0 active 行，digest 与清单一致", () => {
    const m13 = migration("0013_valuation_model_core_0_10_0.sql");
    expect(m13).toContain("'valuation-model-core', '0.10.0', 'production', 'active'");
    expect(m13).toContain(getActiveRelease("valuation-model-core")!.engineArtifactDigest);
    expect(m13).toContain(getActiveRelease("valuation-model-core")!.sharedEngineDigest);
    expect(m13).not.toMatch(/drop\s+(table|column|function)|alter\s+table/i);
    // retire 仅在 0.9.0 守卫通过后执行，且只改 status。
    expect(m13).toMatch(/set status = 'retired'/);
    // 0013 对 0.9.0 行的每个不可变字段的 IS DISTINCT FROM 校验（详见 tests/migration-0013.test.ts 的求值测试）。
    expect(m13).toMatch(/is distinct from/i);
    for (const column of [
      "existing.environment",
      "existing.input_schema_version",
      "existing.output_schema_version",
      "existing.engine_artifact_digest",
      "existing.shared_engine_digest",
      "existing.source_commit_sha",
      "existing.released_at",
      "existing.changelog",
      "existing.definition_manifest",
    ]) {
      expect(m13).toContain(column);
    }
  });

  it("0013 不可变：已存在的 (model_id,version) 行绝不改写 —— do nothing + fail-closed 守卫", () => {
    const m13 = migration("0013_valuation_model_core_0_10_0.sql");
    expect(m13).not.toMatch(/on conflict[\s\S]*?do update/i);
    expect(m13).toMatch(/on conflict \(model_id, version\) do nothing/i);
    expect(m13).toMatch(/raise exception '0013 immutability guard/i);
    expect(m13).toMatch(/row missing after insert/i);
    expect(m13).toMatch(/0013 postcondition guard/i);
  });

  it("0014 是 additive（WP-29）：只新增 cxmt-double-band@1.0.0 active 行，digest 与清单一致，不改写既有迁移", () => {
    const m14 = migration("0014_cxmt_double_band_1_0_0.sql");
    expect(m14).toContain("'cxmt-double-band', '1.0.0', 'production', 'active'");
    expect(m14).toContain(getActiveRelease("cxmt-double-band")!.engineArtifactDigest);
    expect(m14).toContain(getActiveRelease("cxmt-double-band")!.sharedEngineDigest);
    expect(m14).toContain(getActiveRelease("cxmt-double-band")!.sourceCommitSha);
    expect(m14).not.toMatch(/drop\s+(table|column|function)|alter\s+table/i);
    // 首发发布：不 retire 任何行，不改写任何既有行。
    expect(m14).not.toMatch(/set status/i);
    // 历史迁移不包含事后引入 cxmt 版本行的语句。
    for (const name of [
      "0007_model_runs.sql",
      "0008_model_runs_expected_version.sql",
      "0009_model_run_history_replay.sql",
      "0010_model_run_skill_context.sql",
      "0011_blth_dcf_1_1_0.sql",
      "0012_valuation_model_core_0_9_0.sql",
      "0013_valuation_model_core_0_10_0.sql",
    ]) {
      expect(migration(name), name).not.toMatch(/cxmt-double-band/);
    }
  });

  it("0014 不可变：幂等 do nothing + null-safe IS DISTINCT FROM postcondition fail-closed", () => {
    const m14 = migration("0014_cxmt_double_band_1_0_0.sql");
    expect(m14).not.toMatch(/on conflict[\s\S]*?do update/i);
    expect(m14).toMatch(/on conflict \(model_id, version\) do nothing/i);
    expect(m14).toMatch(/raise exception '0014 postcondition guard/i);
    expect(m14).toMatch(/row missing after insert/i);
    for (const column of [
      "v100.model_id",
      "v100.version",
      "v100.environment",
      "v100.status",
      "v100.input_schema_version",
      "v100.output_schema_version",
      "v100.engine_artifact_digest",
      "v100.shared_engine_digest",
      "v100.source_commit_sha",
      "v100.released_at",
      "v100.changelog",
      "v100.definition_manifest",
    ]) {
      expect(m14, column).toContain(`${column} is distinct from`);
    }
  });
});
