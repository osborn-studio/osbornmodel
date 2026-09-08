import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import MarketDashboard from "@/components/MarketDashboard";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

export const dynamic = "force-dynamic";

export default async function MarketDashboardPage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <DashboardShell
      eyebrow="市场追踪 Dashboard"
      title="区域市场监测看板"
      description="手工录入区域供需、竞争对手、租户需求、租金水平与走势、土地及成熟项目交易数据，实时生成指标卡与图表。 数据仅保存在当前浏览器，可导出或打印。"
    >
      <MarketDashboard />
    </DashboardShell>
  );
}
