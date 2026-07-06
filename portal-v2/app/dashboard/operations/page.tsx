import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import OpsDashboard from "@/components/OpsDashboard";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

export const dynamic = "force-dynamic";

export default async function OpsDashboardPage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <DashboardShell
      eyebrow="项目运营 Dashboard"
      title="项目开发与运营看板"
      description="手工录入上架率爬坡、PUE 能耗、收入、出租率、运维成本与资管指标（IRR / YoC / 估值 / EBITDA）， 实时生成运营指标卡、爬坡曲线与标准化资管报告。v1 为手填 + 本地存储框架，数据仅保存在本浏览器。"
    >
      <OpsDashboard />
    </DashboardShell>
  );
}
