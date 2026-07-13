"use client";
import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";

const CODE_MESSAGES: Record<string, string> = {
  INVALID_REQUEST: "邮箱格式不正确",
  AUTH_SERVICE_UNAVAILABLE: "认证服务暂不可用，请稍后再试",
};

export default function RecoverPage() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setMsg("");
    const res = await fetch("/api/auth/recover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok) { setMsg(body.message ?? "如果该邮箱可用，我们已发送重置邮件。"); }
    else { setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "发送失败"); }
  }
  return (
    <AuthShell title="找回密码" subtitle="输入注册邮箱，我们会发送一封重置链接邮件。">
      <form onSubmit={submit} className="grid gap-4">
        <label className="grid gap-2">
          <span style={{ fontSize: 11.5, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--panel-muted)" }}>邮箱</span>
          <input className="lux-input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <button className="lux-btn mt-1" type="submit">发送重置邮件</button>
        <div aria-live="polite" style={{ color: "#8fd6ab", minHeight: 18, fontSize: 13 }}>{msg}</div>
        <div aria-live="polite" style={{ color: "#e08a96", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <div style={{ marginTop: 6, fontSize: 13, borderTop: "1px solid var(--ink-edge)", paddingTop: 16 }}>
        <Link className="lux-link" href="/login">返回登录</Link>
      </div>
    </AuthShell>
  );
}
