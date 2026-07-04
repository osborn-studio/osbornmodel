"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { safeReturnTo } from "@/lib/access/safe-redirect";

export default function LoginPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  function from() { return safeReturnTo(new URLSearchParams(window.location.search).get("from")); }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    if (res.ok) { window.location.href = from(); }
    else setErr((await res.json().catch(() => ({}))).error ?? "登录失败");
  }
  async function google() {
    await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback?from=${encodeURIComponent(from())}` } });
  }
  return (
    <main style={{ maxWidth: 360, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>OSBORN Model</h1>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <input placeholder="邮箱" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <input placeholder="密码" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <button type="submit">登录</button>
        <div style={{ color: "#c00", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <button onClick={google} style={{ marginTop: 12, width: "100%" }}>使用 Google 登录</button>
    </main>
  );
}
