/**
 * AC-03 覆盖门：每个 registry 模型都必须有 golden 或 characterization 套件（5/5）。
 * 通过扫描 tests/ 目录文件名判断，避免仅凭 golden 文件存在而空断言。
 */
import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import path from "node:path";
import { MODELS } from "@/lib/engine/registry";

const TESTS_DIR = path.resolve(__dirname);

// 每个模型 → 其 golden/characterization 套件文件名（相对 tests/）。
const SUITE_BY_MODEL: Record<string, string> = {
  msm: "msm.golden.test.ts",
  "logistics-dev-core": "logistics.golden.test.ts",
  "dc-idc": "dc-idc.golden.test.ts",
  "blth-dcf": "blth-dcf.golden.test.ts",
  "income-hold": "income-hold.characterization.test.ts",
  "valuation-model-core": "valuation-model-core.characterization.test.ts",
  // WP-27：引擎黄金套件（WP-24 fixture 逐字副本）即覆盖证据。
  "cxmt-double-band": "cxmt-double-band.test.ts",
};

describe("AC-03 coverage gate (7/7 golden-or-characterization)", () => {
  const present = new Set(readdirSync(TESTS_DIR));

  it("SUITE_BY_MODEL 恰好覆盖全部 registry 模型（无遗漏/多余）", () => {
    expect(Object.keys(SUITE_BY_MODEL).sort()).toEqual(Object.keys(MODELS).sort());
  });

  for (const id of Object.keys(MODELS)) {
    it(`${id} 有 golden 或 characterization 套件`, () => {
      const file = SUITE_BY_MODEL[id];
      expect(file, `${id} 未登记套件`).toBeDefined();
      expect(present.has(file), `${file} 不存在于 tests/`).toBe(true);
    });
  }

  it("总计 7/7 模型被覆盖", () => {
    const covered = Object.keys(MODELS).filter((id) => present.has(SUITE_BY_MODEL[id]));
    expect(covered.length).toBe(Object.keys(MODELS).length);
    expect(covered.length).toBe(7);
  });
});
