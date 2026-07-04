// 纯函数：中间件门禁决策（与 Next/Supabase I/O 解耦，便于单测）。
export type GateDecision =
  | { action: "pass" }
  | { action: "unauthorized" }
  | { action: "redirect"; to: "/login"; from: string };

const PUBLIC_PREFIXES = ["/login", "/auth/callback", "/api/auth/"];

export function decideGate(pathname: string, hasSession: boolean): GateDecision {
  if (PUBLIC_PREFIXES.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p))) {
    return { action: "pass" };
  }
  if (hasSession) return { action: "pass" };
  if (pathname.startsWith("/api/")) return { action: "unauthorized" };
  return { action: "redirect", to: "/login", from: pathname };
}
