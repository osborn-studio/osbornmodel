import { assertSkill, AccessError } from "@/lib/auth-server";
import {
  listUsersWithEmails,
  listRecentUsageEventsWithEmails,
  approveRegistration,
  rejectRegistration,
  type Actor,
  type UserRowWithEmail,
} from "@/lib/access/policy-service";
import { accessAdminEnabled } from "@/lib/access/feature-flags";
import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// RA-3（checker N6/N3）：本页不再以 legacy role==='admin' 把关，也退役了旧的 tier 变更 server action。
// 现以 grant 引擎的 skill:access.manage 把关，成为访问管理面（列出用户 / 批准 / 拒绝）。
// 所有变更经 policy-service（唯一的 service-role 变更模块），本页不再导入服务角色客户端。
// fail-closed（item 7）：ACCESS_ADMIN_ENABLED 关闭时，页面只显示禁用态、server action 直接拒绝，
// 均不触达 policy-service。

async function requireManager(): Promise<Actor> {
  try {
    const u = await assertSkill("access.manage");
    return { userId: u.id, role: u.role };
  } catch (e) {
    if (e instanceof AccessError) redirect(e.status === 401 ? "/login?from=/admin" : "/account");
    throw e;
  }
}

async function approve(formData: FormData) {
  "use server";
  if (!accessAdminEnabled()) throw new Error("ACCESS_ADMIN_DISABLED");
  const actor = await requireManager();
  await approveRegistration(String(formData.get("id")), actor);
  redirect("/admin");
}

async function reject(formData: FormData) {
  "use server";
  if (!accessAdminEnabled()) throw new Error("ACCESS_ADMIN_DISABLED");
  const actor = await requireManager();
  await rejectRegistration(String(formData.get("id")), actor);
  redirect("/admin");
}

export default async function AdminPage() {
  if (!accessAdminEnabled()) {
    return (
      <main style={{ maxWidth: 720, margin: "6vh auto", fontFamily: "system-ui" }}>
        <h1>访问管理控制台</h1>
        <p style={{ color: "#a00" }}>
          访问管理暂未启用（<code>ACCESS_ADMIN_DISABLED</code>）。该功能在 RA-5 provisioning 与 0006
          事务硬化 + owner GA 落地并显式开启 <code>ACCESS_ADMIN_ENABLED</code> 前不可用。
        </p>
      </main>
    );
  }
  const actor = await requireManager();
  const users = await listUsersWithEmails();
  const activity = actor.role === "admin"
    ? await listRecentUsageEventsWithEmails(actor, "member_activity_review", null, 100)
    : [];
  return (
    <main style={{ maxWidth: 820, margin: "6vh auto", fontFamily: "system-ui" }}>
      <h1>访问管理控制台</h1>
      <p style={{ color: "#666", fontSize: 13 }}>
        授权/撤销与 Owner 数据查阅经 <code>/api/admin/access/*</code>（typed，需 <code>access.manage</code>）。
        角色（admin/owner）为 bootstrap 专属，不在此页变更。
      </p>
      <table cellPadding={6}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
            <th>用户</th>
            <th>role</th>
            <th>status</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {users.map((p: UserRowWithEmail) => (
            <tr key={p.id}>
              <td style={{ fontFamily: "monospace", fontSize: 12 }}>{p.email ?? p.id.slice(0, 8)}</td>
              <td>{p.role ?? "—"}</td>
              <td>{p.status ?? "—"}</td>
              <td style={{ display: "flex", gap: 6 }}>
                <form action={approve}>
                  <input type="hidden" name="id" value={p.id} />
                  <button disabled={p.status === "active"}>批准</button>
                </form>
                <form action={reject}>
                  <input type="hidden" name="id" value={p.id} />
                  <button disabled={p.status === "rejected"}>拒绝</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {actor.role === "admin" && (
        <section style={{ marginTop: 36 }}>
          <h2 style={{ fontSize: 20, marginBottom: 6 }}>最近活动</h2>
          <p style={{ color: "#666", fontSize: 13, marginBottom: 14 }}>
            记录账号、页面路径、功能调用与时间；不记录输入正文、网络地址或浏览器指纹。每次管理员查看也会留审计记录。
          </p>
          <div style={{ overflowX: "auto", border: "1px solid #e4e9f1", borderRadius: 12, background: "#fff" }}>
            <table cellPadding={8} style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #e4e9f1" }}>
                  <th>成员</th><th>活动</th><th>位置</th><th>时间</th>
                </tr>
              </thead>
              <tbody>
                {activity.map((row) => (
                  <tr key={row.id} style={{ borderBottom: "1px solid #eef2f8" }}>
                    <td>{row.user_email ?? `${row.user_id.slice(0, 8)}…`}</td>
                    <td>{row.event_kind === "page_view" ? "浏览页面" : "功能调用"}</td>
                    <td><code>{row.route}</code></td>
                    <td>{new Date(row.created_at).toLocaleString("zh-CN", { timeZone: "America/Los_Angeles" })}</td>
                  </tr>
                ))}
                {activity.length === 0 && (
                  <tr><td colSpan={4} style={{ color: "#8a97ab", padding: 18 }}>暂无活动记录</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
