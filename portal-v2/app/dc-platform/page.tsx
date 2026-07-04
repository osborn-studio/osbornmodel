import Link from "next/link";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import LogoutButton from "@/components/LogoutButton";
import DcPlatformStudio from "@/components/DcPlatformStudio";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DcPlatformPage() {
  const access = await pageAccess("model", "dc-platform");
  if (!access.ok) return <Upsell need="model" tier={access.tier} />;
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <div className="flex items-center gap-4">
            <Link href="/" style={{ color: "var(--muted)", fontSize: 14 }}>← 返回首页</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>数据中心 · 分期开发投资模型</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>DC Platform &amp; Phased Development Model</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          按相 IT 负荷(MW)→fit-out capex→上架爬坡→托管收入→opex/租金→EBITDA→债务→EV/EBITDA 退出，逐相测算并合并，输出稳定经济、YoC、资金来源去向与无杠杆/杠杆 IRR·MoIC。默认载入日本「Project Sakura」案例，可改假设实时重算。
        </p>
        <DcPlatformStudio />
      </main>
    </>
  );
}
