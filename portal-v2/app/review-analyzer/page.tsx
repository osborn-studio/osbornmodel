import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated, sessionUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import ReviewAnalyzerStudio from "@/components/ReviewAnalyzerStudio";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function ReviewAnalyzerPage() {
  if (!(await isAuthenticated())) redirect("/login");
  const user = await sessionUser();
  return (
    <>
      <header className="sticky top-0 z-30" style={{ background: "rgba(244,246,251,.88)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between gap-4" style={{ maxWidth: 1320, padding: "12px 24px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <div className="flex items-center gap-3 text-[12px] text-[var(--muted)]">
            <Link href="/skills/ecommerce.review-analyzer" className="hidden sm:block">Skill 契约</Link>
            {user && <span className="hidden md:block">{user}</span>}
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "30px 24px 64px" }}>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[.18em] text-[var(--blue)]">OSBORN Studio · Ecommerce intelligence</div>
            <h1 className="font-display mt-2 text-[32px] leading-tight">Review Analyzer</h1>
            <p className="mt-3 max-w-[72ch] text-[14px] leading-7 text-[var(--muted)]">把零散评论压缩为可验证的客户之声：22 维信号、主题、痛点、异常与产品行动。Web 适配器沿用上游 V2.2 方法，但不执行本机 CLI、不读取路径，也不向第三方数据源发送请求。</p>
          </div>
          <a href="https://github.com/buluslan/review-analyzer-skill/tree/45195e2cf9327e90458c962431b765949111c97d" target="_blank" rel="noreferrer" className="num rounded-[9px] border border-[var(--border)] bg-white px-3 py-2 text-[11px] text-[var(--muted)]">MIT upstream · 45195e2 ↗</a>
        </div>
        <ReviewAnalyzerStudio />
      </main>
    </>
  );
}
