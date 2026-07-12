"use client";
import { useState } from "react";
import Link from "next/link";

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
    <main style={{ maxWidth: 360, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>找回密码</h1>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <input placeholder="邮箱" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <button type="submit">发送重置邮件</button>
        <div style={{ color: "#080", minHeight: 18, fontSize: 13 }}>{msg}</div>
        <div style={{ color: "#c00", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <div style={{ marginTop: 12, fontSize: 13 }}><Link href="/login">返回登录</Link></div>
    </main>
  );
}
