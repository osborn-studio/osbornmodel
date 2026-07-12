"use client";
import { useState } from "react";
import Link from "next/link";

const CODE_MESSAGES: Record<string, string> = {
  INVALID_REQUEST: "邮箱或密码格式不正确（密码至少 6 位）",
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
    <main style={{ maxWidth: 360, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>注册 OSBORN Model</h1>
      <p style={{ fontSize: 13, color: "#666" }}>首批用户登录后自动激活；名额用完后注册需管理员审批。</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <input placeholder="邮箱" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <input placeholder="密码（留空＝默认密码 12345678）" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <button type="submit">注册</button>
        <div style={{ color: "#080", minHeight: 18, fontSize: 13 }}>{msg}</div>
        <div style={{ color: "#c00", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <div style={{ marginTop: 12, fontSize: 13 }}><Link href="/login">已有账号？登录</Link></div>
    </main>
  );
}
