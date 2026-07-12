"use client";
import { useState } from "react";
import Link from "next/link";
import { safeReturnTo } from "@/lib/access/safe-redirect";

// 登录错误码 → 文案。匿名认证失败统一为 INVALID_CREDENTIALS（不区分密码错/邮箱不存在，杜绝枚举）。
const CODE_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "邮箱或密码错误",
  INVALID_REQUEST: "邮箱与密码必填",
  AUTH_SERVICE_UNAVAILABLE: "认证服务暂不可用，请稍后再试",
};

export default function LoginPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  function from() { return safeReturnTo(new URLSearchParams(window.location.search).get("from")); }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    if (res.ok) { window.location.href = from(); }
    else {
      const body = await res.json().catch(() => ({}));
      setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "登录失败");
    }
  }
  // RA-2 / ADR-007：Google 登录按钮已隐藏——服务端 Google provider 处于 disabled，
  // 该按钮是死路径（点击后无法完成 OAuth）。重新启用需先在 Supabase 控制台配置 provider，
  // 属于后续增量；届时恢复 signInWithOAuth 处理器与按钮。
  return (
    <main style={{ maxWidth: 360, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>OSBORN Model</h1>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <input placeholder="邮箱" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <input placeholder="密码" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <button type="submit">登录</button>
        <div style={{ color: "#c00", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <div style={{ marginTop: 12, fontSize: 13, display: "flex", justifyContent: "space-between" }}>
        <Link href="/register">注册</Link>
        <Link href="/recover">忘记密码？</Link>
      </div>
    </main>
  );
}
