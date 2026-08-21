// WP-23 复审修复：Skill Hub 深链映射。equity.valuation-model-core 必须映射到
// 专属工作台路由（静态段 /models/valuation-model-core，非 /models/[modelId]），
// 与 playground registry 的 route 保持一致（跨文件单一来源校验）。

import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { HUB_ROUTE } from "@/lib/hub-routes";
import { getPlayground, VALUATION_MODEL_CORE_SKILL_ID } from "@/lib/playground/registry";

describe("HUB_ROUTE — equity.valuation-model-core", () => {
  it("映射到专属工作台路由 /models/valuation-model-core", () => {
    expect(HUB_ROUTE["equity.valuation-model-core"]).toBe("/models/valuation-model-core");
  });

  it("与 playground registry 的 route 一致，且目标页面存在于静态路由树", () => {
    const playground = getPlayground(VALUATION_MODEL_CORE_SKILL_ID)!;
    expect(HUB_ROUTE[VALUATION_MODEL_CORE_SKILL_ID]).toBe(playground.route);
    expect(existsSync(resolve(__dirname, "../app/models/valuation-model-core/page.tsx"))).toBe(true);
  });
});
