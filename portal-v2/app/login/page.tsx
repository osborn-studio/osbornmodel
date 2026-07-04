"use client";

import { useState } from "react";
import { safeReturnTo } from "@/lib/access/safe-redirect";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        const from = new URLSearchParams(window.location.search).get("from");
        // 仅允许同源相对路径，拒绝协议绝对 URL 与 //evil.com 开放重定向（Codex 审阅 · 中）
        const safe = safeReturnTo(from);
        window.location.href = safe;
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "登录失败");
      }
    } catch {
      setError("网络错误");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid lg:grid-cols-[1.1fr_0.9fr] min-h-[100dvh]" style={{ background: "#0b1424" }}>
      {/* 左：品牌叙事 */}
      <section className="relative hidden lg:flex flex-col justify-between overflow-hidden px-16 py-14"
        style={{
          borderRight: "1px solid rgba(255,255,255,.1)",
          background:
            "radial-gradient(120% 90% at 80% -10%, rgba(46,117,182,.35), transparent 60%), linear-gradient(135deg,#16294a 0%,#0e1d36 55%,#0b1424 100%)",
        }}>
        <div className="relative z-10 flex items-center gap-3 font-semibold text-[18px]" style={{ color: "#eaf0fa" }}>
          <BrandMark />
          RE-Fund-AI
        </div>
        <div className="relative z-10" style={{ maxWidth: "30ch" }}>
          <h1 className="font-semibold tracking-tight" style={{ color: "#eaf0fa", fontSize: 42, lineHeight: 1.05, margin: "0.2em 0 0.35em" }}>
            房地产承销，<br />在网页上跑通。
          </h1>
          <p style={{ color: "#9fb0c9", lineHeight: 1.7, fontSize: 15 }}>
            登录保护的多模型测算门户。输入与假设发往服务端「黑匣子」，公式逻辑永不下发——IRR、MOIC、现金流、敏感性与利润瀑布，一处算清。
          </p>
        </div>
        <div className="relative z-10 flex gap-9 pt-6" style={{ borderTop: "1px solid rgba(255,255,255,.1)" }}>
          <Kpi label="杠杆 IRR" value="60.4%" pos />
          <Kpi label="投资人 MOIC" value="1.71×" />
          <Kpi label="在册模型" value="3" />
        </div>
      </section>

      {/* 右：登录表单 */}
      <section className="grid place-items-center px-6 py-10">
        <form onSubmit={submit} className="w-full max-w-[380px] rounded-[18px] p-8"
          style={{
            background: "linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.02))",
            border: "1px solid rgba(255,255,255,.1)",
            boxShadow: "0 30px 60px -30px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.06)",
          }}>
          <h2 className="font-semibold tracking-tight" style={{ color: "#eef3fb", fontSize: 20, margin: 0 }}>访问门户</h2>
          <div style={{ color: "#9fb0c9", fontSize: 13, margin: "4px 0 24px" }}>受口令保护 · 计算仅在服务端执行</div>

          <label className="block mb-2 font-medium" style={{ color: "#c7d3e6", fontSize: 12.5 }}>访问口令</label>
          <div className="relative mb-[18px]">
            <span className="absolute" style={{ left: 13, top: 12, color: "#6b80a3" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="4" y="10" width="16" height="10" rx="2" stroke="currentColor" strokeWidth="1.6" /><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.6" /></svg>
            </span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus placeholder="请输入口令"
              className="w-full rounded-[11px] outline-none"
              style={{ background: "#0a1322", border: "1px solid rgba(255,255,255,.12)", color: "#eef3fb", padding: "13px 14px 13px 42px", fontSize: 14 }}
              onFocus={(e) => { e.currentTarget.style.borderColor = "var(--blue)"; e.currentTarget.style.boxShadow = "0 0 0 3px rgba(46,117,182,.22)"; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = "rgba(255,255,255,.12)"; e.currentTarget.style.boxShadow = "none"; }}
            />
          </div>
          {error && <div className="mb-3 text-[13px]" style={{ color: "#f08a8a" }}>{error}</div>}
          <button type="submit" disabled={loading}
            className="w-full font-semibold text-white rounded-[11px] disabled:opacity-60 active:translate-y-px active:scale-[.99] transition"
            style={{ padding: 13, fontSize: 14, border: 0, background: "linear-gradient(135deg,var(--navy),var(--navy2))", boxShadow: "0 8px 20px -8px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.2)" }}>
            {loading ? "登录中…" : "登录"}
          </button>
          <div className="flex items-center justify-center gap-2 mt-[18px]" style={{ color: "#9fb0c9", fontSize: 12 }}>
            <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: "#3fae7a", boxShadow: "0 0 0 3px rgba(63,174,122,.18)" }} />
            黑匣子在线 · v2
          </div>
        </form>
      </section>
    </main>
  );
}

function BrandMark() {
  return (
    <span className="grid place-items-center" style={{ width: 34, height: 34, borderRadius: 9, background: "linear-gradient(135deg,var(--navy),var(--navy2))", boxShadow: "inset 0 1px 0 rgba(255,255,255,.18)" }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M4 19V7l8-4 8 4v12" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /><path d="M9 19v-6h6v6" stroke="#bcd3f2" strokeWidth="1.6" strokeLinejoin="round" /></svg>
    </span>
  );
}

function Kpi({ label, value, pos }: { label: string; value: string; pos?: boolean }) {
  return (
    <div>
      <small className="block mb-1.5" style={{ color: "#9fb0c9", fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase" }}>{label}</small>
      <b className="num" style={{ fontSize: 24, fontWeight: 600, color: pos ? "#3fae7a" : "#eaf0fa" }}>{value}</b>
    </div>
  );
}
