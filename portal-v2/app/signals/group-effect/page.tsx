import Link from "next/link";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import GroupEffectLedger from "@/components/GroupEffectLedger";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function GroupEffectLedgerPage() {
  const access = await pageAccess("model", "signals");
  if (!access.ok) return <Upsell need="model" tier={access.tier} />;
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
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>股票信号台账 · Signals</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>集团效应台账 · Group-Effect Signal Ledger</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          它把每日股票信号记录确定性地汇总为总览仪表盘 + 强/中/弱信号分区、重返 MA20 监控、盲区挖掘；同一批记录与配置永远得到同一份台账。
        </p>
        <GroupEffectLedger />
      </main>
    </>
  );
}
