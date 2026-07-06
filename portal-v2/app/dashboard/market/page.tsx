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
      description="手工录入区域供需、竞争对手、租户需求、租金水平与走势、土地及成熟项目交易数据，实时生成指标卡与图表。 v1 为手填 + 本地存储框架（数据仅保存在本浏览器），后续可接入外部数据源自动填充。"
    >
      <MarketDashboard />
    </DashboardShell>
  );
}
