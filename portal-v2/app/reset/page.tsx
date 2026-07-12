"use client";
import { useState } from "react";
import Link from "next/link";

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
    <main style={{ maxWidth: 360, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>设置新密码</h1>
      {done ? (
        <p>密码已更新，请<Link href="/login">重新登录</Link>。</p>
      ) : (
        <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
          <input placeholder="新密码（至少 6 位）" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <button type="submit">更新密码</button>
          <div style={{ color: "#c00", minHeight: 18, fontSize: 13 }}>{err}</div>
        </form>
      )}
    </main>
  );
}
