import Link from "next/link";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import LogoutButton from "@/components/LogoutButton";
import DcfStudio from "@/components/DcfStudio";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function DcfPage() {
  const access = await pageAccess("model", "dcf");
  if (!access.ok) return <Upsell need="model" tier={access.tier} />;
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</Link>
          <div className="flex items-center gap-4">
            <Link href="/" style={{ color: "var(--muted)", fontSize: 14 }}>返回首页</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>通用 DCF 估值</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>DCF 估值（输入公司名）</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          输入公司名 → AI 解构收入 / 成本结构 → 组合式 DCF（FCFF / EBITDA / 扣非 / 扣 SBC）四变体每股估值区间 + 敏感性。
        </p>
        <DcfStudio />
      </main>
    </>
  );
}
