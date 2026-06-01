"use client";

export default function LogoutButton() {
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }
  return (
    <button
      onClick={logout}
      className="rounded-[9px] bg-white transition active:translate-y-px"
      style={{ border: "1px solid var(--border)", color: "var(--muted)", padding: "7px 12px", fontSize: 12.5 }}
    >
      退出登录
    </button>
  );
}
