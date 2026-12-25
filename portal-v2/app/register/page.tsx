"use client";
import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";

const CODE_MESSAGES: Record<string, string> = {
  INVALID_REQUEST: "邮箱或密码格式不正确。密码至少 6 个字符，且不能为 12345678。",
  AUTH_SERVICE_UNAVAILABLE: "认证服务暂不可用，请稍后再试",
};

export default function RegisterPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setMsg("");
    const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok) { setMsg(body.message ?? "验证邮件已发送，请查收。"); }
    else { setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "注册失败"); }
  }
  return (
    <AuthShell title="注册" subtitle="注册后，账号需经管理员审批。">
      <form onSubmit={submit} className="grid gap-4">
        <label className="grid gap-2">
          <span style={{ fontSize: 11.5, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--panel-muted)" }}>邮箱</span>
          <input className="lux-input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label className="grid gap-2">
          <span style={{ fontSize: 11.5, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--panel-muted)" }}>密码</span>
          <input className="lux-input" placeholder="设置登录密码（至少 6 位）" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={6} />
        </label>
        <button className="lux-btn mt-1" type="submit">创建账号</button>
        <div aria-live="polite" style={{ color: "#8fd6ab", minHeight: 18, fontSize: 13 }}>{msg}</div>
        <div aria-live="polite" style={{ color: "#e08a96", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <div style={{ marginTop: 6, fontSize: 13, borderTop: "1px solid var(--ink-edge)", paddingTop: 16 }}>
        <Link className="lux-link" href="/login">已有账号？登录</Link>
      </div>
    </AuthShell>
  );
}
