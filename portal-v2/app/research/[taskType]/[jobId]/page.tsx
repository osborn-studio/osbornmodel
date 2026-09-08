import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import { RESEARCH_TASKS } from "@/lib/research-tasks";
import ReportViewer from "@/components/ReportViewer";

export const dynamic = "force-dynamic";

export default async function ResearchReportPage({ params }: { params: Promise<{ taskType: string; jobId: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { taskType, jobId } = await params;
  if (!RESEARCH_TASKS[taskType]) notFound();
  return (
    <>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "30px 28px 60px" }}>
        <p className="mb-5 text-[12px] text-[var(--primary)]"><Link href={`/research/${taskType}`}>← 返回研究工作区</Link></p>
        <ReportViewer jobId={jobId} apiBase={`/api/research/jobs`} />
      </main>
    </>
  );
}
