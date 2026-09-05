import { describe, expect, it } from "vitest";
import { decideGate } from "@/lib/access/gate";

describe("decideGate", () => {
  it("放行公开路径（无论有无会话）", () => {
    for (const p of [
      "/login", "/register", "/recover", "/reset", "/pending",
      "/auth/callback", "/auth/confirm", "/api/auth/login", "/api/auth/logout",
      "/api/auth/register", "/api/auth/recover", "/api/auth/reset",
    ]) {
      expect(decideGate(p, { hasSession: false })).toEqual({ action: "pass" });
    }
  });
  it("有会话 + active → 放行任意路径", () => {
    expect(decideGate("/dcf", { hasSession: true, status: "active" })).toEqual({ action: "pass" });
    expect(decideGate("/api/dcf", { hasSession: true, status: "active" })).toEqual({ action: "pass" });
  });
  it("无会话 + 页面 → 重定向 /login 带 from", () => {
    expect(decideGate("/dcf", { hasSession: false })).toEqual({ action: "redirect", to: "/login", from: "/dcf" });
  });
  it("无会话 + API → 401", () => {
    expect(decideGate("/api/dcf", { hasSession: false })).toEqual({ action: "unauthorized" });
  });
});

// AC-A03：pending-by-default 生命周期隔离——非活跃会话在资源鉴权「之上」被拦，码互不相同。
describe("decideGate 生命周期隔离 (AC-A03)", () => {
  it("pending 会话 + 受保护页面 → blocked_lifecycle(page, ACCOUNT_PENDING)", () => {
    expect(decideGate("/dcf", { hasSession: true, status: "pending" }))
      .toEqual({ action: "blocked_lifecycle", code: "ACCOUNT_PENDING", kind: "page" });
  });
  it("pending 会话 + 受保护 API → blocked_lifecycle(api, ACCOUNT_PENDING)", () => {
    expect(decideGate("/api/dcf", { hasSession: true, status: "pending" }))
      .toEqual({ action: "blocked_lifecycle", code: "ACCOUNT_PENDING", kind: "api" });
  });
  it("disabled/rejected → ACCOUNT_DISABLED", () => {
    expect(decideGate("/api/dcf", { hasSession: true, status: "disabled" }))
      .toMatchObject({ action: "blocked_lifecycle", code: "ACCOUNT_DISABLED" });
    expect(decideGate("/api/dcf", { hasSession: true, status: "rejected" }))
      .toMatchObject({ action: "blocked_lifecycle", code: "ACCOUNT_DISABLED" });
  });
  it("缺失 profile（触发器竞态）→ 视为 pending 拒绝，绝不放行", () => {
    expect(decideGate("/api/dcf", { hasSession: true, status: null }))
      .toMatchObject({ action: "blocked_lifecycle", code: "ACCOUNT_PENDING" });
    expect(decideGate("/api/dcf", { hasSession: true }))
      .toMatchObject({ action: "blocked_lifecycle", code: "ACCOUNT_PENDING" });
  });
  it("pending 用户仍可达 /pending、登出、找回、认证 API", () => {
    for (const p of ["/pending", "/api/auth/logout", "/recover", "/reset", "/api/auth/recover"]) {
      expect(decideGate(p, { hasSession: true, status: "pending" })).toEqual({ action: "pass" });
    }
  });
});
