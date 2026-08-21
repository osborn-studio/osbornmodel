/**
 * WP-27：cxmt-double-band 私有模型授权 / IDOR 测试。
 *
 * 模式与 valuation-model-core 相同（skill-first + 直接 model grant + 默认拒绝）：
 * 未显式授权一律不可见；deny 优先不因 skill 放行而豁免。不授予广泛访问。
 */
import { describe, expect, it } from "vitest";
import { MODEL_AUTHZ, resolveModelAccess, type AccessGrant, type AccessSubject } from "@/lib/access/authz";

const SUBJECT: AccessSubject = { userId: "u1", role: null, status: "active" };

function grants(...list: AccessGrant[]): AccessGrant[] {
  return list;
}

describe("cxmt-double-band 授权（MODEL_AUTHZ / IDOR）", () => {
  it("MODEL_AUTHZ 登记映射 equity.cxmt-double-band（无 legacy 模型 id）", () => {
    expect(MODEL_AUTHZ["cxmt-double-band"]).toEqual({ skillId: "equity.cxmt-double-band" });
  });

  it("无 grant → 默认拒绝（不随 registry 接入而放宽）", () => {
    expect(resolveModelAccess(grants(), SUBJECT, "cxmt-double-band")).toBe(false);
  });

  it("skill grant（equity.cxmt-double-band）→ 允许", () => {
    expect(
      resolveModelAccess(
        grants({ resourceKind: "skill", resourceId: "equity.cxmt-double-band", effect: "allow" }),
        SUBJECT,
        "cxmt-double-band",
      ),
    ).toBe(true);
  });

  it("直接 model grant（cxmt-double-band）→ 允许", () => {
    expect(
      resolveModelAccess(
        grants({ resourceKind: "model", resourceId: "cxmt-double-band", effect: "allow" }),
        SUBJECT,
        "cxmt-double-band",
      ),
    ).toBe(true);
  });

  it("其它模型/skill 的 grant 不产生越权访问（IDOR）", () => {
    const otherOnly = grants(
      { resourceKind: "skill", resourceId: "equity.valuation-model-core", effect: "allow" },
      { resourceKind: "skill", resourceId: "equity.blth-dcf", effect: "allow" },
      { resourceKind: "model", resourceId: "blth-dcf", effect: "allow" },
      { resourceKind: "model", resourceId: "dcf", effect: "allow" },
      { resourceKind: "model", resourceId: "msm", effect: "allow" },
    );
    expect(resolveModelAccess(otherOnly, SUBJECT, "cxmt-double-band")).toBe(false);
  });

  it("deny 优先：即使持有 skill allow，命中 deny 仍拒绝", () => {
    const mixed = grants(
      { resourceKind: "skill", resourceId: "equity.cxmt-double-band", effect: "allow" },
      { resourceKind: "model", resourceId: "cxmt-double-band", effect: "deny" },
    );
    expect(resolveModelAccess(mixed, SUBJECT, "cxmt-double-band")).toBe(false);
  });

  it("非 active 账户一律拒绝（生命周期短路）", () => {
    const pending: AccessSubject = { ...SUBJECT, status: "pending" };
    expect(
      resolveModelAccess(
        grants({ resourceKind: "skill", resourceId: "equity.cxmt-double-band", effect: "allow" }),
        pending,
        "cxmt-double-band",
      ),
    ).toBe(false);
  });

  it("已过期的 skill grant 不生效", () => {
    const expired = grants({
      resourceKind: "skill",
      resourceId: "equity.cxmt-double-band",
      effect: "allow",
      expiry: "2020-01-01T00:00:00Z",
    });
    expect(resolveModelAccess(expired, SUBJECT, "cxmt-double-band")).toBe(false);
  });
});
