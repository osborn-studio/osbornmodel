import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import ReportViewer from "@/components/ReportViewer";

export const dynamic = "force-dynamic";

export default async function DiligenceReportPage({ params }: { params: Promise<{ jobId: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const { jobId } = await params;
  return (
    <>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "30px 28px 60px" }}>
        <p className="mb-5 text-[12px] text-[var(--primary)]"><Link href="/diligence">← 返回公司尽调</Link></p>
        <ReportViewer jobId={jobId} />
      </main>
    </>
  );
}
