/**
 * WP-27：cxmt-double-band 集成层测试。
 *  - playground registry 的 model→skill 映射与版本元组（预发布缺席语义）；
 *  - 深链路由存在（/models/cxmt-double-band 静态段页面文件）；
 *  - UI 组件零公式重复（源码级扫描）。
 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CXMT_DOUBLE_BAND_SKILL_ID,
  PLAYGROUNDS,
  getPlayground,
  resolveModel,
  skillIdForModel,
} from "@/lib/playground/registry";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";

describe("playground registry — cxmt-double-band 映射", () => {
  it("modelId → skillId 映射为 equity.cxmt-double-band", () => {
    expect(skillIdForModel("cxmt-double-band")).toBe("equity.cxmt-double-band");
    expect(CXMT_DOUBLE_BAND_SKILL_ID).toBe("equity.cxmt-double-band");
  });

  it("PLAYGROUNDS 登记路由与版本元组（skillVersion 0.1.0 / 源模型 CXMT V7.4）", () => {
    const entry = PLAYGROUNDS.find((p) => p.kind === "model" && p.modelId === "cxmt-double-band");
    expect(entry).toBeDefined();
    if (entry?.kind === "model") {
      expect(entry.route).toBe("/models/cxmt-double-band");
      expect(entry.skillId).toBe("equity.cxmt-double-band");
      expect(entry.version.skillVersion).toBe("0.1.0");
      expect(entry.version.sourceModelVersion).toBe("CXMT V7.4");
    }
    expect(getPlayground("equity.cxmt-double-band")).toBeDefined();
  });

  it("发布行已登记（WP-29 1.0.0）：resolveModel 成功，引擎/版本位就位", () => {
    expect(getActiveRelease("cxmt-double-band")!.version).toBe("1.0.0");
    expect(getModel("cxmt-double-band")!.version).toBe("1.0.0");
    const def = getPlayground("equity.cxmt-double-band")!;
    expect(resolveModel(def)).toBeDefined();
    if (def.kind === "model") {
      expect(def.version.engineVersion).toBe("1.0.0");
      expect(def.version.inputSchemaVersion).toBe("1.0.0");
      expect(def.version.outputSchemaVersion).toBe("1.0.0");
      expect(def.version.releaseDigest).toBe(getActiveRelease("cxmt-double-band")!.engineArtifactDigest);
    }
  });
});

describe("深链与 UI 零公式", () => {
  const pagePath = path.join(process.cwd(), "app/models/cxmt-double-band/page.tsx");
  const workbenchPath = path.join(process.cwd(), "components/models/cxmt/CxmtWorkbench.tsx");

  it("深链存在：/models/cxmt-double-band 专属静态段页面文件", () => {
    expect(existsSync(pagePath)).toBe(true);
    const source = readFileSync(pagePath, "utf8");
    expect(source).toContain("CxmtWorkbench");
    expect(source).toContain("pageModelAccess");
  });

  it("CxmtWorkbench 组件不含估值公式（零重复）", () => {
    expect(existsSync(workbenchPath)).toBe(true);
    const source = readFileSync(workbenchPath, "utf8");
    for (const forbidden of [
      "Math.pow",
      "wacc - g",
      "1 + wacc",
      "gordonTv",
      "midYearPv",
      "computeCxmt",
      "fcff.map",
      "reduce(",
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });

  it("CxmtWorkbench 零算术推导：不重构 EV−equity / equity÷perShare（WP-27 复审修复）", () => {
    const source = readFileSync(workbenchPath, "utf8");
    for (const forbidden of [
      "enterpriseValue -",
      "equityValue -",
      "equityValue /",
      "perShare /",
      "/ result.cycle",
      "- result.cycle",
      "/ result.paradigm",
      "- result.paradigm",
      "净负债（EV−股权价值）",
      "总股本（股权价值/每股）",
    ]) {
      expect(source).not.toContain(forbidden);
    }
    // 回显值来源（WP-27 final）：共享资本结构/现价/单位/期间全部渲染适配器
    // workbenchDisplay 预格式化投影（workbenchContext 的 copy-safe 直接值的
    // 展示串化），组件零算术、零自拼单位。
    expect(source).toContain("result.workbenchDisplay.capitalStructure.netDebt");
    expect(source).toContain("result.workbenchDisplay.capitalStructure.shares");
    expect(source).toContain("result.workbenchDisplay.capitalStructure.currentPrice");
    expect(source).toContain("result.workbenchDisplay.capitalStructure.currencyAndUnits");
    expect(source).toContain("result.workbenchDisplay.capitalStructure.periods");
  });

  it("CXMT 渲染层零历史陈旧锚点（源码扫描：组件与页面文案/注释均无数字）", () => {
    for (const p of [workbenchPath, pagePath]) {
      const source = readFileSync(p, "utf8");
      for (const anchor of ["16.3", "24.01", "33.16"]) {
        expect(source).not.toContain(anchor);
      }
    }
    // 限制渲染走 workbench 安全投影（排除历史锚点），而非引擎原文。
    const source = readFileSync(workbenchPath, "utf8");
    expect(source).toContain("result.workbenchKnownLimits");
    expect(source).not.toContain("result.knownLimits.map");
  });
});
