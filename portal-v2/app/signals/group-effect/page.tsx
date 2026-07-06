import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import GroupEffectLedger from "@/components/models/signals/GroupEffectLedger";

export const dynamic = "force-dynamic";

export default async function GroupEffectLedgerPage() {
  const access = await pageAccess("model", "signals");
  if (!access.ok) return <Upsell tier={access.tier} />;
  return (
    <ModelShell title="集团效应台账 · Group-Effect Signal Ledger" currency="A股">
      <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15, marginBottom: 8 }}>
        它把每日股票信号记录确定性地汇总为总览仪表盘 + 强/中/弱信号分区、重返 MA20 监控、盲区挖掘；同一批记录与配置永远得到同一份台账。
      </p>
      <GroupEffectLedger />
    </ModelShell>
  );
}
