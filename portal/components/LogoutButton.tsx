"use client";

export default function LogoutButton() {
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }
  return (
    <button
      onClick={logout}
      className="text-xs rounded-md px-2.5 py-1.5"
      style={{ border: "1px solid var(--border)", color: "var(--muted)" }}
    >
      退出登录
    </button>
  );
}
