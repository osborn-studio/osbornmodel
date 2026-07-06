import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import DcPlatformStudio from "@/components/models/dc-platform/DcPlatformStudio";

export const dynamic = "force-dynamic";

export default async function DcPlatformPage() {
  const access = await pageAccess("model", "dc-platform");
  if (!access.ok) return <Upsell tier={access.tier} />;
  return (
    <ModelShell title="数据中心 · 分期开发投资模型" currency="USD">
      <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15, marginBottom: 8 }}>
        按相 IT 负荷(MW)→fit-out capex→上架爬坡→托管收入→opex/租金→EBITDA→债务→EV/EBITDA 退出，逐相测算并合并，输出稳定经济、YoC、资金来源去向与无杠杆/杠杆 IRR·MoIC。默认载入日本「Project Sakura」案例，可改假设实时重算。
      </p>
      <DcPlatformStudio />
    </ModelShell>
  );
}
