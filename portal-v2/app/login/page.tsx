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

import LuxTicker from "@/components/LuxTicker";

export default function LoginPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  function from() { return safeReturnTo(new URLSearchParams(window.location.search).get("from")); }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    if (res.ok) { window.location.href = from(); return; }
    const body = await res.json().catch(() => ({}));
    setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "登录失败");
    setBusy(false);
  }
  // RA-2 / ADR-007：Google 登录按钮保持隐藏——服务端 provider disabled，恢复属后续增量。
  return (
    <main className="flex min-h-dvh" style={{ background: "var(--ink-deep)", color: "var(--panel-text)" }}>
      {/* 左墙：终端幕墙（<lg 隐藏） */}
      {/* min-w-0：防止跑马灯的 max-content 宽度经 min-width:auto 撑爆 flex 行 */}
      <section className="ink-grid relative hidden min-w-0 flex-1 flex-col justify-between lg:flex" style={{ padding: "48px 56px 0", borderRight: "1px solid var(--ink-edge)" }}>
        <header className="rise flex items-center gap-3" style={{ "--d": ".05s" } as React.CSSProperties}>
          <span className="grid place-items-center" style={{ width: 34, height: 34, borderRadius: 9, border: "1px solid var(--gold-dim)", background: "linear-gradient(160deg, rgba(201,164,78,.22), rgba(201,164,78,.05))" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <path d="M4 19V7l8-4 8 4v12" stroke="var(--gold-bright)" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M9 19v-6h6v6" stroke="var(--gold)" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="font-display" style={{ fontSize: 15, letterSpacing: ".22em", fontWeight: 500 }}>OSBORN&nbsp;MODEL</span>
        </header>

        <div style={{ maxWidth: 640, paddingBottom: 40 }}>
          <div className="rise" style={{ "--d": ".18s", fontSize: 12, letterSpacing: ".3em", color: "var(--gold)", fontWeight: 600, textTransform: "uppercase" } as React.CSSProperties}>
            承销测算门户
          </div>
          <h1 className="font-display rise" style={{ "--d": ".28s", fontSize: 52, lineHeight: 1.14, fontWeight: 550, margin: "18px 0 20px", letterSpacing: "-0.01em" } as React.CSSProperties}>
            数字之下，
            <br />
            自有<span style={{ color: "var(--gold-bright)" }}>确定性</span>。
          </h1>
          <p className="rise" style={{ "--d": ".38s", color: "var(--panel-muted)", fontSize: 15, lineHeight: 1.85, maxWidth: "44ch" } as React.CSSProperties}>
            多模型黑匣子计算引擎：输入与假设在浏览器，公式与口径在服务端。
            IRR · MOIC · 现金流 · 敏感性 · 利润瀑布，每一次计算都可版本化追溯。
          </p>
          <div className="rise flex gap-8" style={{ "--d": ".48s", margin: "34px 0 30px" } as React.CSSProperties}>
            {[["计算位置", "服务端"], ["源公式下发", "无"], ["发布", "版本化"]].map(([k, v]) => (
              <div key={k}>
                <small className="block" style={{ fontSize: 10.5, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--panel-muted)", marginBottom: 6 }}>{k}</small>
                <b className="num" style={{ fontSize: 17, color: "var(--panel-text)", fontWeight: 600 }}>{v}</b>
              </div>
            ))}
          </div>
        </div>

        <div className="rise" style={{ "--d": ".6s", margin: "0 -56px" } as React.CSSProperties}>
          <LuxTicker />
        </div>
      </section>

      {/* 右舱：登录表单 */}
      <section className="flex w-full flex-col justify-center lg:w-[460px]" style={{ background: "var(--ink-panel)", padding: "48px 44px" }}>
        <div className="rise mb-9 flex items-center gap-3 lg:hidden" style={{ "--d": ".02s" } as React.CSSProperties}>
          <span className="font-display" style={{ fontSize: 14, letterSpacing: ".22em", fontWeight: 500 }}>OSBORN&nbsp;MODEL</span>
        </div>

        <div className="rise" style={{ "--d": ".12s" } as React.CSSProperties}>
          <h2 className="font-display" style={{ fontSize: 30, fontWeight: 550, letterSpacing: ".01em", marginBottom: 8 }}>登录</h2>
          <p style={{ color: "var(--panel-muted)", fontSize: 13.5, lineHeight: 1.7, marginBottom: 30 }}>
            首次使用？直接用你的邮箱 + 默认密码登录即可开户。
          </p>
        </div>

        <form onSubmit={submit} className="rise grid gap-4" style={{ "--d": ".22s" } as React.CSSProperties}>
          <label className="grid gap-2">
            <span style={{ fontSize: 11.5, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--panel-muted)" }}>邮箱</span>
            <input className="lux-input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </label>
          <label className="grid gap-2">
            <span style={{ fontSize: 11.5, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--panel-muted)" }}>密码</span>
            <input className="lux-input" placeholder="••••••••" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          <button className="lux-btn mt-1" type="submit" disabled={busy}>{busy ? "验证中…" : "进入工作台"}</button>
          <div aria-live="polite" style={{ color: "#e08a96", minHeight: 20, fontSize: 13 }}>{err}</div>
        </form>

        <div className="rise flex items-center justify-between" style={{ "--d": ".32s", fontSize: 13, borderTop: "1px solid var(--ink-edge)", paddingTop: 18 } as React.CSSProperties}>
          <Link className="lux-link" href="/register">注册新账号</Link>
          <Link className="lux-link" href="/recover">忘记密码？</Link>
        </div>
        <p className="rise" style={{ "--d": ".42s", marginTop: 22, fontSize: 12, lineHeight: 1.7, color: "#5d7089" } as React.CSSProperties}>
          内测阶段 · 任意邮箱 + 默认密码 12345678 首次登录即自动开户，首批 3 位自动获得 Owner 席位；
          进入后请在「账户 → 修改密码」更换默认密码。
        </p>
        <p style={{ marginTop: 10, fontSize: 11.5, lineHeight: 1.7, color: "#5d7089" }}>
          为保障内部系统安全，登录后会记录账号、页面路径、功能调用与时间；不记录输入正文、网络地址或浏览器指纹。
        </p>
      </section>
    </main>
  );
}
