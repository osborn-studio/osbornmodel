// WP-23 复审修复：模型资源 Skill-first 授权（lib/access/authz.resolveModelAccess）。
// 顺序：skill/equity.valuation-model-core 优先，兼容直接 model/valuation-model-core
// 与遗留 model/dcf grant。deny 优先 + 默认拒绝地板在全部候选上统一判定，
// 不因 skill 放行而豁免 deny；生命周期（非 active）仍然短路拒绝。

import { describe, expect, it } from "vitest";
import { resolveModelAccess, type AccessGrant, type AccessSubject } from "@/lib/access/authz";

const subject: AccessSubject = { userId: "u1", role: null, status: "active" };

function grant(kind: string, id: string, effect: "allow" | "deny" = "allow"): AccessGrant {
  return { resourceKind: kind, resourceId: id, effect, expiry: null };
}

describe("resolveModelAccess — valuation-model-core Skill-first", () => {
  it("skill grant（skill/equity.valuation-model-core）→ allow", () => {
    expect(resolveModelAccess([grant("skill", "equity.valuation-model-core")], subject, "valuation-model-core")).toBe(true);
  });

  it("直接 model grant（model/valuation-model-core）→ allow（兼容）", () => {
    expect(resolveModelAccess([grant("model", "valuation-model-core")], subject, "valuation-model-core")).toBe(true);
  });

  it("遗留 model/dcf grant → allow（模型抽象自 generic-dcf 的用户不丢失访问）", () => {
    expect(resolveModelAccess([grant("model", "dcf")], subject, "valuation-model-core")).toBe(true);
  });

  it("无关 skill / 无关 model grant → deny（默认拒绝地板）", () => {
    expect(resolveModelAccess([grant("skill", "equity.blth-dcf"), grant("model", "blth-dcf")], subject, "valuation-model-core")).toBe(false);
    expect(resolveModelAccess([], subject, "valuation-model-core")).toBe(false);
  });

  it("任一候选资源命中 deny → deny（skill allow 不得豁免 model deny）", () => {
    expect(
      resolveModelAccess(
        [grant("skill", "equity.valuation-model-core"), grant("model", "valuation-model-core", "deny")],
        subject,
        "valuation-model-core",
      ),
    ).toBe(false);
    expect(
      resolveModelAccess(
        [grant("model", "dcf"), grant("skill", "equity.valuation-model-core", "deny")],
        subject,
        "valuation-model-core",
      ),
    ).toBe(false);
  });

  it("过期 allow 不生效；未过期 allow 生效", () => {
    const expired = { ...grant("skill", "equity.valuation-model-core"), expiry: "2020-01-01T00:00:00Z" };
    expect(resolveModelAccess([expired], subject, "valuation-model-core")).toBe(false);
    const valid = { ...grant("skill", "equity.valuation-model-core"), expiry: "2999-01-01T00:00:00Z" };
    expect(resolveModelAccess([valid], subject, "valuation-model-core")).toBe(true);
  });

  it("非 active 账号一律拒绝（生命周期短路在资源授权之上）", () => {
    for (const status of ["pending", "disabled", "rejected"] as const) {
      expect(
        resolveModelAccess([grant("skill", "equity.valuation-model-core")], { ...subject, status }, "valuation-model-core"),
      ).toBe(false);
    }
  });

  it("subject 作用域：他人专属 grant 不放行", () => {
    const others = { ...grant("skill", "equity.valuation-model-core"), subjectUserId: "someone-else" };
    expect(resolveModelAccess([others], subject, "valuation-model-core")).toBe(false);
  });

  it("skill 分类 grant（skill_category + membership）同样生效（与单资源引擎同语义）", () => {
    expect(
      resolveModelAccess(
        [grant("skill_category", "equity-core")],
        subject,
        "valuation-model-core",
        [{ categoryId: "equity-core", resourceKind: "skill", resourceId: "equity.valuation-model-core" }],
      ),
    ).toBe(true);
  });

  it("无映射模型退化为纯 model 授权（行为与 resolveEffectiveAccess 一致）", () => {
    expect(resolveModelAccess([grant("model", "income-hold")], subject, "income-hold")).toBe(true);
    expect(resolveModelAccess([grant("model", "dcf")], subject, "income-hold")).toBe(false);
  });
});

// 复审修复：blth-dcf 的 Skill-first 映射（修复前的真实缺口——
// skill/equity.blth-dcf allow grant 曾无法解锁 BLTH 卡片/页面）。
describe("resolveModelAccess — blth-dcf Skill-first（复审修复）", () => {
  it("skill grant（skill/equity.blth-dcf）→ allow", () => {
    expect(resolveModelAccess([grant("skill", "equity.blth-dcf")], subject, "blth-dcf")).toBe(true);
  });

  it("直接 model grant（model/blth-dcf）→ allow（兼容保留）", () => {
    expect(resolveModelAccess([grant("model", "blth-dcf")], subject, "blth-dcf")).toBe(true);
  });

  it("其他 Skill grant（valuation-core / cxmt / buffett）不能解锁 blth-dcf（原子隔离）", () => {
    expect(resolveModelAccess([grant("skill", "equity.valuation-model-core")], subject, "blth-dcf")).toBe(false);
    expect(resolveModelAccess([grant("skill", "equity.cxmt-double-band")], subject, "blth-dcf")).toBe(false);
    expect(resolveModelAccess([grant("skill", "investment.buffett-system-flow")], subject, "blth-dcf")).toBe(false);
  });

  it("BLTH skill deny 覆盖直接 model allow（deny 优先，不因 skill allow 豁免）", () => {
    expect(
      resolveModelAccess(
        [grant("model", "blth-dcf"), grant("skill", "equity.blth-dcf", "deny")],
        subject,
        "blth-dcf",
      ),
    ).toBe(false);
    // 反向同样：skill allow 不豁免 model deny。
    expect(
      resolveModelAccess(
        [grant("skill", "equity.blth-dcf"), grant("model", "blth-dcf", "deny")],
        subject,
        "blth-dcf",
      ),
    ).toBe(false);
  });

  it("blth skill grant 不能解锁其他模型（原子隔离对称面）", () => {
    expect(resolveModelAccess([grant("skill", "equity.blth-dcf")], subject, "valuation-model-core")).toBe(false);
    expect(resolveModelAccess([grant("skill", "equity.blth-dcf")], subject, "cxmt-double-band")).toBe(false);
  });

  it("非 active 账号即使持有 BLTH skill allow 也拒绝（生命周期短路）", () => {
    for (const status of ["pending", "disabled", "rejected"] as const) {
      expect(
        resolveModelAccess([grant("skill", "equity.blth-dcf")], { ...subject, status }, "blth-dcf"),
      ).toBe(false);
    }
  });
});
