import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import OpsDashboard from "@/components/OpsDashboard";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function OpsDashboardPage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <div className="flex items-center gap-3.5" style={{ color: "var(--muted)", fontSize: 13 }}>
            <Link href="/" style={{ color: "var(--navy)", fontWeight: 600 }}>← 返回首页</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>项目运营 Dashboard</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>项目开发与运营看板</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          手工录入上架率爬坡、PUE 能耗、收入、出租率、运维成本与资管指标（IRR / YoC / 估值 / EBITDA），
          实时生成运营指标卡、爬坡曲线与标准化资管报告。v1 为手填 + 本地存储框架，数据仅保存在本浏览器。
        </p>
        <OpsDashboard />
      </main>
    </>
  );
}
