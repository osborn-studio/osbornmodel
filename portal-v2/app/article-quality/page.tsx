import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import ArticleQualityStudio from "@/components/article-quality/ArticleQualityStudio";

export const dynamic = "force-dynamic";

export default async function ArticleQualityPage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "30px 24px 64px" }}>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[.18em] text-[var(--blue)]">CONTENT WORKSPACE</div>
            <h1 className="font-display mt-2 text-[32px] leading-tight">文章质量检查</h1>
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
