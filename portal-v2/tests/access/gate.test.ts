import { describe, expect, it } from "vitest";
import { decideGate } from "@/lib/access/gate";

describe("decideGate", () => {
  it("放行公开路径（无论有无会话）", () => {
    for (const p of ["/login", "/auth/callback", "/api/auth/login", "/api/auth/logout"]) {
      expect(decideGate(p, false)).toEqual({ action: "pass" });
    }
  });
  it("有会话 → 放行任意路径", () => {
    expect(decideGate("/dcf", true)).toEqual({ action: "pass" });
    expect(decideGate("/api/dcf", true)).toEqual({ action: "pass" });
  });
  it("无会话 + 页面 → 重定向 /login 带 from", () => {
    expect(decideGate("/dcf", false)).toEqual({ action: "redirect", to: "/login", from: "/dcf" });
  });
  it("无会话 + API → 401", () => {
    expect(decideGate("/api/dcf", false)).toEqual({ action: "unauthorized" });
  });
});
