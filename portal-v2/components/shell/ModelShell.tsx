import Link from "next/link";
import { currentUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

// 纯展示壳：标题 + 面包屑 + 套餐 chip + 「服务端计算」徽标 + 登出 + 预留 freshData/historyRail 槽（C/D 用）。
export function ModelShellView({ title, currency, tier, version, freshData = null, historyRail = null, children }: {
  title: string; currency: string; tier: string; version?: string;
  freshData?: React.ReactNode; historyRail?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <>
      <header className="sticky top-0 z-30" style={{ background: "rgba(244,246,251,.85)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center gap-4" style={{ maxWidth: 1320, padding: "11px 24px" }}>
          <Link href="/" aria-label="首页"><BrandMark size={28} /></Link>
          <span className="flex items-center gap-2" style={{ color: "var(--soft)", fontSize: 13 }}><Link href="/">模型</Link> ›</span>
          <div className="flex items-center gap-2.5 bg-white rounded-[10px] font-semibold" style={{ border: "1px solid var(--border)", padding: "7px 12px", fontSize: 13 }}>
            {title}
            {version && (
              <span className="num" title="模型活跃版本（provisional，待 owner B1 确认）" style={{ fontSize: 10.5, color: "var(--soft)", background: "#f2f4f8", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px" }}>v{version}</span>
            )}
            <span className="num" style={{ fontSize: 10.5, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 6, padding: "1px 6px" }}>{currency}</span>
          </div>
          <span className="flex-1" />
          {freshData}
          <Link href="/account" className="hidden sm:flex items-center rounded-full bg-white" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12, color: "var(--muted)" }}>套餐：{tier}</Link>
          <span className="hidden sm:flex items-center gap-2 rounded-full bg-white" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12, color: "var(--muted)" }}>
            <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: "var(--positive)", boxShadow: "0 0 0 3px rgba(31,122,77,.16)" }} /> 服务端计算
          </span>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "20px 24px 56px" }}>
        {historyRail}
        {children}
      </main>
    </>
  );
}

export async function ModelShell(props: { title: string; currency: string; version?: string; freshData?: React.ReactNode; historyRail?: React.ReactNode; children: React.ReactNode }) {
  const user = await currentUser();
  return <ModelShellView {...props} tier={user?.tier ?? "free"} />;
}
