import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated, sessionUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import ArticleQualityStudio from "@/components/article-quality/ArticleQualityStudio";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function ArticleQualityPage() {
  if (!(await isAuthenticated())) redirect("/login");
  const user = await sessionUser();
  return (
    <>
      <header className="sticky top-0 z-30" style={{ background: "rgba(244,246,251,.88)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between gap-4" style={{ maxWidth: 1320, padding: "12px 24px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <div className="flex items-center gap-3 text-[12px] text-[var(--muted)]">
            <Link href="/skills/content.article-quality-analyzer" className="hidden sm:block">Skill 契约</Link>
            {user && <span className="hidden md:block">{user}</span>}
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "30px 24px 64px" }}>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[.18em] text-[var(--blue)]">OSBORN Studio · Content intelligence</div>
            <h1 className="font-display mt-2 text-[32px] leading-tight">Article Quality Analyzer</h1>
            <p className="mt-3 max-w-[72ch] text-[14px] leading-7 text-[var(--muted)]">
              八维度确定性文章质量评级：110 分制、S/A/B/C 四级。金融画像为源框架精确规则，其余五个画像为保守重建。全部在浏览器本地计算——零网络、零存储，正文仅作文本扫描，绝不执行。
            </p>
          </div>
          <span className="num rounded-[9px] border border-[var(--border)] bg-white px-3 py-2 text-[11px] text-[var(--muted)]">Deterministic · v2.0.0-osborn.1</span>
        </div>
        <ArticleQualityStudio />
      </main>
    </>
  );
}
