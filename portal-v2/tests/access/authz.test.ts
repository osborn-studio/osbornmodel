import { describe, expect, it } from "vitest";
import {
  resolveEffectiveAccess,
  hasSkill,
  type AccessGrant,
  type AccessSubject,
  type CategoryMembership,
} from "@/lib/access/authz";

// —— 固定被试主体（RA-1 recon 三用户矩阵的合成 ID，无真实用户）——
const active: AccessSubject = { userId: "u-active", role: "owner", status: "active" };
const pending: AccessSubject = { userId: "u-pending", role: null, status: "pending" };
const rejected: AccessSubject = { userId: "u-rejected", role: null, status: "rejected" };
const disabled: AccessSubject = { userId: "u-disabled", role: "owner", status: "disabled" };
const tester: AccessSubject = { userId: "u-tester", role: "owner", status: "active" };

const allow = (kind: string, id: string, extra: Partial<AccessGrant> = {}): AccessGrant => ({
  subjectUserId: null, resourceKind: kind, resourceId: id, effect: "allow", ...extra,
});
const deny = (kind: string, id: string, extra: Partial<AccessGrant> = {}): AccessGrant => ({
  subjectUserId: null, resourceKind: kind, resourceId: id, effect: "deny", ...extra,
});

// all-models category (kind model) contains msm + income-hold（含 dcf/pitch 见 migration，本处取子集）。
const memberships: CategoryMembership[] = [
  { categoryId: "all-models", resourceKind: "model", resourceId: "msm" },
  { categoryId: "all-models", resourceKind: "model", resourceId: "income-hold" },
];

const NOW = new Date("2026-07-12T00:00:00Z");
const PAST = "2026-07-01T00:00:00Z";
const FUTURE = "2026-08-01T00:00:00Z";

describe("resolveEffectiveAccess — 22 RA-1 recon vectors", () => {
  it("V1 default-deny: active + 无 grant ⇒ deny", () => {
    expect(resolveEffectiveAccess([], active, "model", "blth-dcf", [], NOW)).toBe(false);
  });

  it("V2 direct allow ⇒ allow", () => {
    expect(resolveEffectiveAccess([allow("model", "blth-dcf")], active, "model", "blth-dcf", [], NOW)).toBe(true);
  });

  it("V3 kind 不匹配：skill grant 不解锁 model", () => {
    expect(resolveEffectiveAccess([allow("skill", "model.run")], active, "model", "model.run", [], NOW)).toBe(false);
  });

  it("V4 resource 不匹配：model:msm 不解锁 model:dc-idc", () => {
    expect(resolveEffectiveAccess([allow("model", "msm")], active, "model", "dc-idc", [], NOW)).toBe(false);
  });

  it("V5 deny 优先：allow+deny 同资源 ⇒ deny", () => {
    const g = [allow("model", "msm"), deny("model", "msm")];
    expect(resolveEffectiveAccess(g, active, "model", "msm", [], NOW)).toBe(false);
  });

  it("V6 category 展开 allow：model_category:all-models ⇒ allow model:msm", () => {
    const g = [allow("model_category", "all-models")];
    expect(resolveEffectiveAccess(g, active, "model", "msm", memberships, NOW)).toBe(true);
  });

  it("V7 category 非成员：all-models 不含 blth-dcf ⇒ deny", () => {
    const g = [allow("model_category", "all-models")];
    expect(resolveEffectiveAccess(g, active, "model", "blth-dcf", memberships, NOW)).toBe(false);
  });

  it("V8 deny 优先压过 category 展开", () => {
    const g = [allow("model_category", "all-models"), deny("model", "msm")];
    expect(resolveEffectiveAccess(g, active, "model", "msm", memberships, NOW)).toBe(false);
  });

  it("V9 过期 grant 被剔除 ⇒ deny", () => {
    const g = [allow("model", "msm", { expiry: PAST })];
    expect(resolveEffectiveAccess(g, active, "model", "msm", [], NOW)).toBe(false);
  });

  it("V10 未过期 grant 有效 ⇒ allow", () => {
    const g = [allow("model", "msm", { expiry: FUTURE })];
    expect(resolveEffectiveAccess(g, active, "model", "msm", [], NOW)).toBe(true);
  });

  it("V11 生命周期短路：pending 即便有 allow grant ⇒ deny", () => {
    expect(resolveEffectiveAccess([allow("model", "msm")], pending, "model", "msm", [], NOW)).toBe(false);
  });

  it("V12 生命周期短路：rejected ⇒ deny", () => {
    expect(resolveEffectiveAccess([allow("model", "msm")], rejected, "model", "msm", [], NOW)).toBe(false);
  });

  it("V13 生命周期短路：disabled ⇒ deny", () => {
    expect(resolveEffectiveAccess([allow("model", "msm")], disabled, "model", "msm", [], NOW)).toBe(false);
  });

  it("V14 active 通过（对照 V11-13）", () => {
    expect(resolveEffectiveAccess([allow("model", "msm")], active, "model", "msm", [], NOW)).toBe(true);
  });

  it("V15 无通配符：grant model:'*' 不匹配 model:msm", () => {
    expect(resolveEffectiveAccess([allow("model", "*")], active, "model", "msm", [], NOW)).toBe(false);
  });

  it("V16 skill allow：skill:model.run ⇒ allow", () => {
    expect(hasSkill([allow("skill", "model.run")], active, "model.run", [], NOW)).toBe(true);
  });

  it("V17 skill 默认拒绝：无 grant ⇒ deny audit.read", () => {
    expect(hasSkill([], active, "audit.read", [], NOW)).toBe(false);
  });

  it("V18 tester 缺 access.manage：只有 run.* 三能力 ⇒ deny access.manage", () => {
    const g = [allow("skill", "model.run"), allow("skill", "run.read_own"), allow("skill", "run.export_own")];
    expect(hasSkill(g, tester, "access.manage", [], NOW)).toBe(false);
    // 但拥有的三能力仍解锁
    expect(hasSkill(g, tester, "model.run", [], NOW)).toBe(true);
  });

  it("V19 owner 拥有 access.manage ⇒ allow", () => {
    expect(hasSkill([allow("skill", "access.manage")], active, "access.manage", [], NOW)).toBe(true);
  });

  it("V20 app 资源：allow app:osborn-model ⇒ allow；未授的 app ⇒ deny", () => {
    const g = [allow("app", "osborn-model")];
    expect(resolveEffectiveAccess(g, active, "app", "osborn-model", [], NOW)).toBe(true);
    expect(resolveEffectiveAccess(g, active, "app", "other", [], NOW)).toBe(false);
  });

  it("V21 dcf/pitch 回归：显式 grant 后可用，无 grant 时（无通配符兜底）被拒", () => {
    // 有显式 grant ⇒ allow（证明非规范 ID 作为显式资源可用）
    expect(resolveEffectiveAccess([allow("model", "dcf")], active, "model", "dcf", [], NOW)).toBe(true);
    expect(resolveEffectiveAccess([allow("model", "pitch")], active, "model", "pitch", [], NOW)).toBe(true);
    // 无 grant ⇒ deny（旧 '*' 通配符已删，不再兜底放行所有人）
    expect(resolveEffectiveAccess([], active, "model", "dcf", [], NOW)).toBe(false);
    expect(resolveEffectiveAccess([], active, "model", "pitch", [], NOW)).toBe(false);
  });

  it("V22 subject 作用域：他人的 grant 不解锁本人", () => {
    const g = [allow("model", "msm", { subjectUserId: "someone-else" })];
    expect(resolveEffectiveAccess(g, active, "model", "msm", [], NOW)).toBe(false);
    // 同一 grant 若属于本人则放行
    const own = [allow("model", "msm", { subjectUserId: active.userId })];
    expect(resolveEffectiveAccess(own, active, "model", "msm", [], NOW)).toBe(true);
  });
});
