import Link from "next/link";
import { currentUser, sessionUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import ChangePasswordForm from "@/components/ChangePasswordForm";

export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { admin: "管理员 · Root", owner: "Owner" };

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[16px] bg-white" style={{ border: "1px solid var(--border)", boxShadow: "0 18px 36px -28px rgba(15,27,48,.18)", padding: "22px 24px" }}>
      <h2 className="font-semibold tracking-tight" style={{ fontSize: 15.5, marginBottom: 16 }}>{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4" style={{ padding: "9px 0", borderBottom: "1px solid var(--border-soft)", fontSize: 13.5 }}>
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  );
}

export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/account");
  const email = await sessionUser();
  return (
    <main className="mx-auto" style={{ maxWidth: 720, padding: "34px 24px 60px" }}>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <Link href="/" style={{ fontSize: 12.5, color: "var(--muted)" }}>← 返回工作台</Link>
          <h1 className="font-semibold tracking-tight" style={{ fontSize: 26, marginTop: 8 }}>账户</h1>
        </div>
        <LogoutButton />
      </div>

      <div className="grid gap-[18px]">
        <Card title="基本信息">
          <Row label="邮箱">{email ?? "—"}</Row>
          <Row label="角色">
            <span style={{ color: user.role === "admin" ? "var(--gold)" : undefined }}>
              {ROLE_LABEL[user.role ?? ""] ?? "普通用户"}
            </span>
          </Row>
          <Row label="套餐">{user.tier}</Row>
          <Row label="账号状态">{user.status === "active" ? "已激活" : user.status}</Row>
          {user.role === "admin" && (
            <div style={{ paddingTop: 12, fontSize: 13 }}>
              <Link href="/admin" style={{ color: "var(--navy)", fontWeight: 600 }}>管理控制台 →</Link>
            </div>
          )}
        </Card>

        <Card title="修改密码">
          <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7, marginBottom: 16 }}>
            如果你还在使用默认密码 <code className="num" style={{ background: "#eef2f8", border: "1px solid #e2e8f1", borderRadius: 6, padding: "1px 6px", fontSize: 12 }}>12345678</code>，请立即更换。改完后旧密码即刻失效。
          </p>
          <ChangePasswordForm />
        </Card>

        <Card title="活动记录说明">
          <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.75 }}>
            系统会保存你的页面访问路径、功能调用和时间，用于权限审计、问题排查与产品改进；不会保存输入正文、网络地址或浏览器指纹。管理员查看全员活动时也会留下审计记录。
          </p>
        </Card>
      </div>
    </main>
  );
}
