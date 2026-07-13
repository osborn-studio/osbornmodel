"use client";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";

// 待激活/非活跃账号落地页。生命周期被拦截的会话会被 gate/proxy 送到这里，
// 允许其访问登出与找回，但不进入应用资源。
async function logout() {
  await fetch("/api/auth/logout", { method: "POST" });
  window.location.href = "/login";
}

export default function PendingPage() {
  return (
    <AuthShell title="账号待激活" subtitle="你的账号已创建，正在等待管理员审批；审批通过后即可访问模型。如账号被停用，请联系管理员。">
      <div className="flex items-center gap-4" style={{ fontSize: 13.5 }}>
        <button className="lux-btn" style={{ width: "auto", padding: "10px 18px" }} onClick={logout}>退出登录</button>
        <Link className="lux-link" href="/recover">找回密码</Link>
      </div>
    </AuthShell>
  );
}
