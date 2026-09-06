import { financeRuntimeState } from "@/lib/playground/finance-flags";
import Link from "next/link";
import { FINANCE_WORKBENCHES, FINANCE_CAPABILITIES, type FinanceWorkbenchId } from "@/lib/playground/finance-registry";

export function FinanceNavigation({ only }: { only?: FinanceWorkbenchId }) {
  return <section aria-label="金融 Playground" className="my-8">
    <h2 className="text-xl font-semibold">金融 Playground</h2>
    <p className="my-3 text-sm text-[var(--muted)]">四个工作台与一个共用数据工具。各能力按运行开关分别开放样例和上传；联网数据未开放。Hub 评分与运行结果分开记录。</p>
    <div className="grid gap-4 md:grid-cols-2">
      {FINANCE_WORKBENCHES.filter(w => !only || w.id === only).map(w => <article key={w.id} id={w.id === "valuation" ? "finance-valuation" : w.id} className="rounded-xl border border-[var(--border)] bg-white p-5">
        <h3 className="font-semibold"><Link href={w.route}>{w.title} →</Link></h3>
        <ul className="mt-3 space-y-3 text-sm">{FINANCE_CAPABILITIES.filter(c => c.workbench === w.id).map(c => <li key={c.skillId}>
          <span>{c.phase === "F5" ? <Link href="/finance#portfolio-review">{c.title} →</Link> : c.phase === "F4" && financeRuntimeState(c.skillId).state === "available" ? <Link href="/finance#financial-facts">{c.title} →</Link> : c.title}</span><span className="ml-2 text-[var(--muted)]">{financeRuntimeState(c.skillId).state === "available" ? "样例 / 上传已开放" : `待开放 · ${c.phase}`}</span>
          <div className="break-all text-xs text-[var(--soft)]">{c.skillId}</div>
        </li>)}</ul>
        <p className="mt-3 text-xs text-[var(--muted)]">联网：数据覆盖与许可待验收。</p>
      </article>)}
    </div>
  </section>;
}
