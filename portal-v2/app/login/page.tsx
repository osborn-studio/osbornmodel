"use client";
import { useState } from "react";
import Link from "next/link";
import { safeReturnTo } from "@/lib/access/safe-redirect";
const CODE_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "邮箱或密码错误",
  INVALID_REQUEST: "邮箱与密码必填",
  AUTH_SERVICE_UNAVAILABLE: "认证服务暂不可用，请稍后再试",
};
export default function LoginPage() {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (res.ok) {
        window.location.href = safeReturnTo(
          new URLSearchParams(window.location.search).get("from"),
        );
        return;
      }
      const body = await res.json().catch(() => ({}));
      setErr(CODE_MESSAGES[body.code as string] ?? body.error ?? "登录失败");
    } catch {
      setErr("连接暂时中断，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-story">
        <Link href="/" className="app-wordmark">
          <span className="app-symbol" aria-hidden="true">
            o<span>m</span>
          </span>
          <span>
            OSBORN <b>Model</b>
          </span>
        </Link>
        <div>
          <p className="experience-kicker">SKILL PLAYGROUND</p>
          <h1>
            好用的能力，
            <br />
            亲手试一试。
          </h1>
          <p>
            把优秀的 Skills
            变成可操作的工具。选一个任务，填写熟悉的表单，从真实返回的结果中找到下一步。
          </p>
          <div className="login-demonstration">
            <b>选择任务</b>
            <span>→</span>
            <b>调整输入</b>
            <span>→</span>
            <b>核对结果</b>
          </div>
        </div>
        <footer>
          Model 用来试用 ·{" "}
          <a
            href="https://osbornhub.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            Hub 用来发现与获取 Skills ↗
          </a>
        </footer>
      </section>
      <section className="login-form-panel">
        <h2>进入你的工作台</h2>
        <p>登录后，选择账户已开通的能力开始试用。</p>
        <form onSubmit={submit}>
          <label>
            邮箱
            <input
              placeholder="you@example.com"
              inputMode="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              type="password"
              placeholder="输入登录密码"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button type="submit" disabled={busy}>
            {busy ? "验证中…" : "进入工作台"}
          </button>
          <div className="login-error" role="alert">
            {err}
          </div>
        </form>
        <div className="login-links">
          <Link href="/register">注册新账号</Link>
          <Link href="/recover">忘记密码？</Link>
        </div>
        <p className="login-audit-note">
          页面访问与功能调用会留下活动记录，用于权限审计与问题排查；活动记录不包含输入正文。
        </p>
      </section>
    </main>
  );
}
