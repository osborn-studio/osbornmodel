import Link from "next/link";
import type { ReactNode } from "react";

// 认证流（注册/找回/重设/待激活）的统一「Ink & Gold」外壳：
// 居中单栏暗面板 + 品牌字标，与登录页同一设计语言，保证 登录→注册→找回 的视觉连续。
export default function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="ink-grid flex min-h-dvh items-center justify-center" style={{ background: "var(--ink-deep)", color: "var(--panel-text)", padding: "32px 20px" }}>
      <div className="rise w-full" style={{ maxWidth: 420 }}>
        <Link href="/login" className="mb-7 flex items-center justify-center gap-3" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="grid place-items-center" style={{ width: 32, height: 32, borderRadius: 9, border: "1px solid var(--gold-dim)", background: "linear-gradient(160deg, rgba(201,164,78,.22), rgba(201,164,78,.05))" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M4 19V7l8-4 8 4v12" stroke="var(--gold-bright)" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M9 19v-6h6v6" stroke="var(--gold)" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="font-display" style={{ fontSize: 14, letterSpacing: ".22em", fontWeight: 500 }}>OSBORN&nbsp;MODEL</span>
        </Link>
        <div className="rounded-[16px]" style={{ background: "var(--ink-panel)", border: "1px solid var(--ink-edge)", padding: "34px 32px", boxShadow: "0 32px 64px -40px rgba(0,0,0,.8)" }}>
          <h1 className="font-display" style={{ fontSize: 25, fontWeight: 550, marginBottom: subtitle ? 8 : 24, letterSpacing: ".01em" }}>{title}</h1>
          {subtitle && <p style={{ color: "var(--panel-muted)", fontSize: 13.5, lineHeight: 1.7, marginBottom: 24 }}>{subtitle}</p>}
          {children}
        </div>
      </div>
    </main>
  );
}
