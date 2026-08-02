import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import ReportViewer from "@/components/ReportViewer";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DiligenceReportPage({ params }: { params: Promise<{ jobId: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { jobId } = await params;
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <div className="flex items-center gap-4">
            <Link href="/diligence" style={{ fontSize: 13, color: "var(--navy)", fontWeight: 600 }}>← 返回任务列表</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "30px 28px 60px" }}>
        <ReportViewer jobId={jobId} />
      </main>
    </>
  );
}
