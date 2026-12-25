import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth-server";
import OspaWorkbench from "@/components/playground/osborn-pa-team/OspaWorkbench";
import "./ospa.css";

export const dynamic = "force-dynamic";

export default async function OsbornPaTeamPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.status !== "active") redirect("/pending");

  return (
    <main className="ospa mx-auto max-w-[1320px] px-5 pt-7 pb-12 sm:px-6">
      <header className="mb-6">
        <div className="text-[11px] font-semibold tracking-[.18em] text-[var(--blue)]">团队协作</div>
        <h1 className="font-display mt-2 text-[32px] leading-tight">Osborn PA 团队助手</h1>
        <p className="mt-3 leading-7 text-[var(--muted)]">
          选择一个请求，看助手如何用 ospa 查日程、分配任务，以及什么时候会停下来等你确认。
        </p>
        <p className="mt-3 border-l-2 border-[var(--primary)] bg-[var(--accent-wash)] px-4 py-3 text-[13px] leading-6">
          这里用的是虚构数据，不连接公司系统。示例的步骤按 Skill 的规则预先编排，命令在数据上真实执行，没有调用大模型。
        </p>
      </header>
      <OspaWorkbench initialNow={new Date().toISOString()} />
    </main>
  );
}
