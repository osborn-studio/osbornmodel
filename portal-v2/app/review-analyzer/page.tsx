import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import ReviewAnalyzerStudio from "@/components/ReviewAnalyzerStudio";

export const dynamic = "force-dynamic";

export default async function ReviewAnalyzerPage() {
  if (!(await isAuthenticated())) redirect("/login");
  return (
    <>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "30px 24px 64px" }}>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[.18em] text-[var(--blue)]">CONTENT WORKSPACE</div>
            <h1 className="font-display mt-2 text-[32px] leading-tight">用户评论分析</h1>
            <p className="mt-3 max-w-[72ch] text-[14px] leading-7 text-[var(--muted)]">粘贴评论，或从示例开始，整理用户的主题、痛点与改进机会。分析会在云端生成；请结合原评论核对每项结论。</p>
          </div>
          <a href="https://github.com/buluslan/review-analyzer-skill/tree/45195e2cf9327e90458c962431b765949111c97d" target="_blank" rel="noreferrer" className="num rounded-[9px] border border-[var(--border)] bg-white px-3 py-2 text-[11px] text-[var(--muted)]">MIT upstream · 45195e2 ↗</a>
        </div>
        <ReviewAnalyzerStudio />
      </main>
    </>
  );
}
