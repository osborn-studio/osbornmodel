"use client";

import { useState } from "react";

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
        const params = new URLSearchParams(window.location.search);
        window.location.href = params.get("from") || "/";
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
    <main className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="text-2xl font-semibold" style={{ color: "var(--primary)" }}>
            RE-Fund-AI
          </div>
          <div className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            房地产承销模型 · 在线测算门户
          </div>
        </div>
        <form
          onSubmit={submit}
          className="rounded-xl bg-white p-6 shadow-sm"
          style={{ border: "1px solid var(--border)" }}
        >
          <label className="block text-sm font-medium mb-2">访问口令</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            placeholder="请输入口令"
            className="w-full rounded-lg px-3 py-2 outline-none focus:ring-2"
            style={{ border: "1px solid var(--border)" }}
          />
          {error && (
            <div className="mt-3 text-sm" style={{ color: "var(--negative)" }}>
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={loading}
            className="mt-5 w-full rounded-lg py-2.5 text-white font-medium disabled:opacity-60"
            style={{ background: "var(--primary)" }}
          >
            {loading ? "登录中…" : "登录"}
          </button>
        </form>
        <p className="mt-4 text-center text-xs" style={{ color: "var(--muted)" }}>
          受登录保护 · 计算逻辑仅在服务端执行
        </p>
      </div>
    </main>
  );
}
