"use client";
import { useState } from "react";

// 账户页内嵌改密码表单：复用 /api/auth/reset（会话内 auth.updateUser），无需邮件链接。
const CODE_MESSAGES: Record<string, string> = {
  INVALID_REQUEST: "密码长度不足（至少 6 位）",
  EXPIRED_RECOVERY: "会话已失效，请重新登录后再试",
  AUTH_SERVICE_UNAVAILABLE: "认证服务暂不可用，请稍后再试",
};

const field: React.CSSProperties = {
  width: "100%",
  border: "1px solid var(--border)",
  borderRadius: 10,
  padding: "10px 12px",
  fontSize: 14,
  background: "#fff",
  outline: "none",
};

export default function ChangePasswordForm() {
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setErr("");
    if (pw.length < 6) { setErr("密码至少 6 位"); return; }
    if (pw !== pw2) { setErr("两次输入的密码不一致"); return; }
    setBusy(true);
    const res = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
    setBusy(false);
    if (res.ok) { setMsg("密码已更新，下次登录请使用新密码。"); setPw(""); setPw2(""); return; }
    const body = await res.json().catch(() => ({}));
    setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "更新失败");
  }
  return (
    <form onSubmit={submit} className="grid gap-3" style={{ maxWidth: 360 }}>
      <label className="grid gap-1.5">
        <span style={{ fontSize: 12, color: "var(--muted)" }}>新密码</span>
        <input style={field} type="password" placeholder="至少 6 位" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
      </label>
      <label className="grid gap-1.5">
        <span style={{ fontSize: 12, color: "var(--muted)" }}>确认新密码</span>
        <input style={field} type="password" placeholder="再输入一次" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
      </label>
      <button
        type="submit"
        disabled={busy}
        className="rounded-[10px] transition active:translate-y-px"
        style={{ background: "var(--navy)", color: "#fff", padding: "10px 16px", fontSize: 13.5, fontWeight: 600, border: "1px solid var(--navy)", cursor: "pointer", width: "fit-content" }}
      >
        {busy ? "更新中…" : "更新密码"}
      </button>
      <div aria-live="polite" style={{ minHeight: 18, fontSize: 13 }}>
        {msg && <span style={{ color: "var(--positive)" }}>{msg}</span>}
        {err && <span style={{ color: "var(--negative)" }}>{err}</span>}
      </div>
    </form>
  );
}
