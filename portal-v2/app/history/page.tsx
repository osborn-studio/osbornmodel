import Link from "next/link";
import { currentUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { MyWork } from "@/components/memory/MyWork";

// 操作记录页：SSR 门禁（未登录跳登录）。admin 由 /api/history 返回全量视图，其他人仅本人。
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/history");
  return (
    <main className="mx-auto" style={{ maxWidth: 760, padding: "34px 24px 60px" }}>
      <div className="mb-5">
        <Link href="/" style={{ fontSize: 12.5, color: "var(--muted)" }}>← 返回工作台</Link>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 26, marginTop: 8 }}>
          {user.role === "admin" ? "操作记录" : "我的工作"}
        </h1>
      </div>
      <MyWork />
    </main>
  );
}
