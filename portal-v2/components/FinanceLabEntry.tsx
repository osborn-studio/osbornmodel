import Link from 'next/link';
import { FINANCE_CAPABILITIES } from '@/lib/playground/finance-registry';
import { financeRuntimeState } from '@/lib/playground/finance-flags';
import { EXTENDED_SKILLS, extendedEnabled } from '@/lib/finance-lab-v2/catalog';

export default function FinanceLabEntry() {
 const enabled=FINANCE_CAPABILITIES.filter(s=>financeRuntimeState(s.skillId).state==='available').length+EXTENDED_SKILLS.filter(s=>process.env.VERCEL==='1'&&extendedEnabled(s.id)).length;
 return <section aria-label="金融技能实验室入口" className="my-6 flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-[var(--border)] bg-white p-6">
  <div><p className="text-xs font-semibold tracking-widest text-[var(--blue)]">FINANCE LAB</p><h2 className="mt-2 text-xl font-semibold">金融技能实验室</h2><p className="mt-2 text-sm text-[var(--muted)]">29 项能力统一入口 · {enabled} 项服务器已开放，个人权限另行核验。</p><p className="mt-1 text-sm text-[var(--muted)]">载入教学样例 → 修改业务字段或材料 → 云端运行 → 核对结果与来源。</p></div>
  <Link href="/finance/lab" className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-semibold text-white">进入实验室 →</Link>
 </section>;
}
