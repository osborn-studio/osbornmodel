"use client";
import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";

const CODE_MESSAGES: Record<string, string> = {
  INVALID_REQUEST: "密码长度不足（至少 6 位）",
  EXPIRED_RECOVERY: "重置链接已失效，请重新发起找回",
  AUTH_SERVICE_UNAVAILABLE: "认证服务暂不可用，请稍后再试",
};

export default function ResetPage() {
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false); const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const res = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    if (res.ok) { setDone(true); }
    else {
      const body = await res.json().catch(() => ({}));
      setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "重置失败");
    }
  }
  return (
    <AuthShell title="设置新密码" subtitle="设置后将替换当前密码（含默认密码 12345678）。">
      {done ? (
        <p style={{ fontSize: 14, lineHeight: 1.8, color: "var(--panel-muted)" }}>
          密码已更新，请<Link className="lux-link" style={{ color: "var(--gold-bright)" }} href="/login">重新登录</Link>。
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          <label className="grid gap-2">
            <span style={{ fontSize: 11.5, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--panel-muted)" }}>新密码</span>
            <input className="lux-input" placeholder="至少 6 位" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <button className="lux-btn mt-1" type="submit">更新密码</button>
          <div aria-live="polite" style={{ color: "#e08a96", minHeight: 18, fontSize: 13 }}>{err}</div>
        </form>
      )}
    </AuthShell>
  );
}
