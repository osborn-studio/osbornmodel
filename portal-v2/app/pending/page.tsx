"use client";
import Link from "next/link";

// 待激活/非活跃账号落地页。生命周期被拦截的会话会被 gate/proxy 送到这里，
// 允许其访问登出与找回，但不进入应用资源。
async function logout() {
  await fetch("/api/auth/logout", { method: "POST" });
  window.location.href = "/login";
}

export default function PendingPage() {
  return (
    <main style={{ maxWidth: 420, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>账号待激活</h1>
      <p style={{ color: "#666", fontSize: 14, lineHeight: 1.6 }}>
        你的账号已创建，正在等待管理员审批。审批通过后即可访问模型。
        如你的账号被停用，请联系管理员。
      </p>
      <div style={{ marginTop: 16, display: "flex", gap: 16, fontSize: 14 }}>
        <button onClick={logout}>退出登录</button>
        <Link href="/recover">找回密码</Link>
      </div>
    </main>
  );
}
