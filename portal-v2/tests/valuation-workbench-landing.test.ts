/**
 * WP-30/31/33：统一估值 landing 元数据验收测试。
 * 覆盖：恰好四张注册表卡片、展示版本对齐、逐卡片 grant 互不串联、旧 profile
 * 重定向映射、Nike 示例隔离、预警中心可见性、组合 Skill 无公式声明、
 * 注册表重复拒绝仍然生效。
 */
import { describe, expect, it } from "vitest";
import {
  BLTH_DCF_SKILL_ID,
  BUFFETT_SYSTEM_FLOW_SKILL_ID,
  CXMT_DOUBLE_BAND_SKILL_ID,
  VALUATION_MODEL_CORE_SKILL_ID,
  listPlaygrounds,
  validatePlaygroundRegistry,
} from "@/lib/playground/registry";
import {
  COMPOSITE_NO_FORMULA_STATEMENT,
  COMPOSITE_SKILL_ID,
  COMPOSITE_SKILL_VERSION,
  LANDING_CARD_COPY,
  LANDING_SKILL_VERSIONS,
  LANDING_WARNINGS,
  LEGACY_PROFILE_REDIRECTS,
  NIKE_EXAMPLE_DISCLOSURE,
  NIKE_EXAMPLE_PROFILE,
  assertLandingCardCount,
  buildLandingCards,
} from "@/lib/valuation-workbench/landing";
import { HUB_ROUTE } from "@/lib/hub-routes";

const ALL_AVAILABLE = {
  [VALUATION_MODEL_CORE_SKILL_ID]: true,
  [CXMT_DOUBLE_BAND_SKILL_ID]: true,
  [BLTH_DCF_SKILL_ID]: true,
  [BUFFETT_SYSTEM_FLOW_SKILL_ID]: true,
};

describe("恰好四张注册表原子卡片", () => {
  it("PLAYGROUNDS 恰好 4 条，且每条都有 landing 文案", () => {
    expect(listPlaygrounds()).toHaveLength(4);
    for (const def of listPlaygrounds()) {
      expect(LANDING_CARD_COPY[def.skillId], def.skillId).toBeDefined();
    }
  });

  it("buildLandingCards 逐卡片携带注册表 route / runtime kind / engine 版本", () => {
    const cards = buildLandingCards(ALL_AVAILABLE);
    assertLandingCardCount(cards);
    const bySkill = new Map(cards.map((c) => [c.skillId, c]));
    expect(bySkill.get(BUFFETT_SYSTEM_FLOW_SKILL_ID)).toMatchObject({
      route: "/playground/buffett-system-flow",
      runtimeKind: "workflow",
    });
    expect(bySkill.get(VALUATION_MODEL_CORE_SKILL_ID)).toMatchObject({
      route: "/models/valuation-model-core",
      runtimeKind: "model",
    });
    expect(bySkill.get(CXMT_DOUBLE_BAND_SKILL_ID)).toMatchObject({
      route: "/models/cxmt-double-band",
      runtimeKind: "model",
    });
    expect(bySkill.get(BLTH_DCF_SKILL_ID)).toMatchObject({
      route: "/models/blth-dcf",
      runtimeKind: "model",
    });
    for (const card of cards) {
      const registry = listPlaygrounds().find((d) => d.skillId === card.skillId)!;
      expect(card.engineVersion).toBe(registry.version.engineVersion);
      expect(card.releaseDigest).toBe(registry.version.releaseDigest);
    }
  });

  it("展示 Skill 版本对齐目标 Catalog：Buffett/Core/CXMT 0.1.0、BLTH 0.2.0", () => {
    expect(LANDING_SKILL_VERSIONS).toEqual({
      [BUFFETT_SYSTEM_FLOW_SKILL_ID]: "0.1.0",
      [VALUATION_MODEL_CORE_SKILL_ID]: "0.1.0",
      [CXMT_DOUBLE_BAND_SKILL_ID]: "0.1.0",
      [BLTH_DCF_SKILL_ID]: "0.2.0",
    });
    const cards = new Map(buildLandingCards(ALL_AVAILABLE).map((c) => [c.skillId, c.skillVersion]));
    expect(cards.get(BLTH_DCF_SKILL_ID)).toBe("0.2.0");
    expect(cards.get(BUFFETT_SYSTEM_FLOW_SKILL_ID)).toBe("0.1.0");
  });

  it("一个卡片的 grant 不解锁另一张卡片（可用性逐卡片独立）", () => {
    const cards = buildLandingCards({
      ...ALL_AVAILABLE,
      [CXMT_DOUBLE_BAND_SKILL_ID]: false,
    });
    const cxmt = cards.find((c) => c.skillId === CXMT_DOUBLE_BAND_SKILL_ID)!;
    const others = cards.filter((c) => c.skillId !== CXMT_DOUBLE_BAND_SKILL_ID);
    expect(cxmt.available).toBe(false);
    expect(others.every((c) => c.available)).toBe(true);
  });

  it("assertLandingCardCount 在非 4 张时 fail-fast", () => {
    expect(() => assertLandingCardCount([])).toThrow(/exactly 4/);
  });

  it("注册表重复拒绝仍然生效（既有护栏）", () => {
    const base = [...listPlaygrounds()] as unknown as ReturnType<typeof listPlaygrounds>;
    const duplicated = [...base, { ...base[0] }];
    const errors = validatePlaygroundRegistry(duplicated);
    expect(errors.length).toBeGreaterThan(0);
    expect(validatePlaygroundRegistry(base)).toEqual([]);
  });
});

describe("组合 Skill：路由 / 审计聚合器，无公式", () => {
  it("声明 equity.auditable-valuation-workbench@0.2.0 且明确不含公式", () => {
    expect(COMPOSITE_SKILL_ID).toBe("equity.auditable-valuation-workbench");
    expect(COMPOSITE_SKILL_VERSION).toBe("0.2.0");
    expect(COMPOSITE_NO_FORMULA_STATEMENT).toContain("不实现任何估值公式");
    expect(COMPOSITE_NO_FORMULA_STATEMENT).toContain("路由与审计聚合");
  });
});

describe("预警中心可见性", () => {
  it("包含六类既有告警（通用/CXMT 来源 BS、CXMT WACC、BLTH 终值集中度、provenance/重放）", () => {
    const keys = LANDING_WARNINGS.map((w) => w.key);
    expect(keys).toEqual(expect.arrayContaining([
      "generic-source-bs",
      "cxmt-source-bs",
      "cxmt-wacc-reasonability",
      "blth-terminal-concentration",
      "provenance-incomplete",
      "replay-unavailable",
    ]));
    for (const warning of LANDING_WARNINGS) {
      expect(warning.title.length).toBeGreaterThan(0);
      expect(warning.description).not.toMatch(/忽略|跳过告警|自动修复/);
    }
  });
});

describe("旧 profile 迁移映射", () => {
  it("十条旧 profile 全部映射到原子工作台", () => {
    expect(LEGACY_PROFILE_REDIRECTS).toEqual({
      "generic-dcf": "/models/valuation-model-core",
      generic: "/models/valuation-model-core",
      "valuation-model-core": "/models/valuation-model-core",
      cxmt: "/models/cxmt-double-band",
      "cxmt-double-band": "/models/cxmt-double-band",
      blth: "/models/blth-dcf",
      "blth-dcf": "/models/blth-dcf",
      buffett: "/playground/buffett-system-flow",
      "buffett-system-flow": "/playground/buffett-system-flow",
    });
  });

  it("Nike 示例不在重定向表内（保留为标注视图）", () => {
    expect(LEGACY_PROFILE_REDIRECTS[NIKE_EXAMPLE_PROFILE]).toBeUndefined();
    expect(NIKE_EXAMPLE_DISCLOSURE).toContain("有限示例");
    expect(NIKE_EXAMPLE_DISCLOSURE).toContain("不是原子 Skill 卡片");
  });
});

describe("HUB_ROUTE 五条估值映射", () => {
  it("组合 + 四个原子 Skill 全部映射，且与注册表 route 一致", () => {
    expect(HUB_ROUTE["equity.auditable-valuation-workbench"]).toBe("/valuation-workbench");
    expect(HUB_ROUTE[BUFFETT_SYSTEM_FLOW_SKILL_ID]).toBe("/playground/buffett-system-flow");
    expect(HUB_ROUTE[VALUATION_MODEL_CORE_SKILL_ID]).toBe("/models/valuation-model-core");
    expect(HUB_ROUTE[CXMT_DOUBLE_BAND_SKILL_ID]).toBe("/models/cxmt-double-band");
    expect(HUB_ROUTE[BLTH_DCF_SKILL_ID]).toBe("/models/blth-dcf");
    for (const def of listPlaygrounds()) {
      expect(HUB_ROUTE[def.skillId]).toBe(def.route);
    }
  });
});
