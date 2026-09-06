import { financeRuntimeState } from "@/lib/playground/finance-flags";
import Link from "next/link";
import { FINANCE_WORKBENCHES, FINANCE_CAPABILITIES, financeCapabilityRoute, type FinanceWorkbenchId } from "@/lib/playground/finance-registry";

export function FinanceNavigation({ only }: { only?: FinanceWorkbenchId }) {
  return <section aria-label="金融 Playground" className="my-8">
    <h2 className="text-xl font-semibold"><Link href="/finance/lab">金融 Playground · 进入统一实验室 →</Link></h2>
    <p className="my-3 text-sm text-[var(--muted)]">四个工作台与一个共用数据工具。下方为首批十项入口，全部 29 项在实验室内按权限与开关开放。可编辑业务字段与材料；联网数据未开放。Hub 评分与运行结果分开记录。</p>
    <div className="grid gap-4 md:grid-cols-2">
      {FINANCE_WORKBENCHES.filter(w => !only || w.id === only).map(w => <article key={w.id} id={w.id === "valuation" ? "finance-valuation" : w.id} className="rounded-xl border border-[var(--border)] bg-white p-5">
        <h3 className="font-semibold"><Link href={financeCapabilityRoute(FINANCE_CAPABILITIES.find(c=>c.workbench===w.id)!.skillId)!}>{w.title} →</Link></h3>
        <ul className="mt-3 space-y-3 text-sm">{FINANCE_CAPABILITIES.filter(c => c.workbench === w.id).map(c => <li key={c.skillId}>
          <span><Link href={financeCapabilityRoute(c.skillId)!}>{c.title} →</Link></span><span className="ml-2 text-[var(--muted)]">{financeRuntimeState(c.skillId).state === "available" ? "样例 / 上传已开放" : `待开放 · ${c.phase}`}</span>
          <div className="break-all text-xs text-[var(--soft)]">{c.skillId}</div>
        </li>)}</ul>
        <p className="mt-3 text-xs text-[var(--muted)]">联网：数据覆盖与许可待验收。</p>
      </article>)}
    </div>
  </section>;
}
