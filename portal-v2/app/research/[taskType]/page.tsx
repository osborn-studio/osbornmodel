import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import { RESEARCH_TASKS } from "@/lib/research-tasks";
import ResearchPanel from "@/components/ResearchPanel";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function ResearchPage({ params }: { params: Promise<{ taskType: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { taskType } = await params;
  const task = RESEARCH_TASKS[taskType];
  if (!task) notFound();
  // 只向客户端组件传可序列化字段（不能传 buildInput 函数 → 否则 Server→Client 报错 500）。
  const taskView = { id: task.id, title: task.title, kicker: task.kicker, intro: task.intro, fields: task.fields };
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>{task.kicker}</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>{task.title}</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>{task.intro}</p>
        <ResearchPanel task={taskView} />
      </main>
    </>
  );
}
