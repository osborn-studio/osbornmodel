import { currentUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/account");
  return (
    <main style={{ maxWidth: 480, margin: "8vh auto", fontFamily: "system-ui" }}>
      <h1>账户</h1>
      <p>套餐：<b>{user.tier}</b>　角色：{user.role}</p>
      {user.role === "admin" && <p><a href="/admin">管理控制台 →</a></p>}
      <p><a href="/reset">修改密码 →</a></p>
      <form action="/api/auth/logout" method="post"><button>退出登录</button></form>
    </main>
  );
}
