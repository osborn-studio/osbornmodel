import Link from "next/link";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

/**
 * market/operations 两个 Dashboard 页面共用的页面外壳：
 * 顶部粘性 header（品牌 + 返回首页 + 登出）+ main 容器 + eyebrow/标题/说明文案块。
 * 逐字迁移自两个页面原有的重复 JSX，鉴权守卫（isAuthenticated/redirect）保留在各自页面中。
 */
export function DashboardShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <div className="flex items-center gap-3.5" style={{ color: "var(--muted)", fontSize: 13 }}>
            <Link href="/" style={{ color: "var(--navy)", fontWeight: 600 }}>← 返回首页</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>{eyebrow}</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>{title}</h1>
        <p style={{ color: "var(--muted)", maxWidth: "66ch", lineHeight: 1.7, fontSize: 15 }}>
          {description}
        </p>
        {children}
      </main>
    </>
  );
}
