import CompanyUpdate from '@/components/company-research/CompanyUpdate';
import {companyUpdateEnabled} from '@/lib/playground/finance-flags';
import PortfolioReview from '@/components/finance/PortfolioReview';
import {SKILLS as REVIEW_SKILLS} from '@/lib/finance-kernels/portfolio-review/schema';
import {portfolioReviewEnabled} from '@/lib/playground/finance-flags';
import FinancialFacts from "@/components/finance/FinancialFacts";
import { SKILLS } from "@/lib/finance-kernels/financial-facts/schema";
import { financialFactsEnabled } from "@/lib/playground/finance-flags";
import ThreeStatement from "@/components/finance/ThreeStatement";
import { companyOnepagerEnabled, threeStatementEnabled } from "@/lib/playground/finance-flags";
import { pageAccess } from "@/lib/access/page-guard";
import CompanyOnePager from "@/components/company-research/CompanyOnePager";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import { FinanceNavigation } from "@/components/FinanceNavigation";
export const dynamic = "force-dynamic";
export default async function FinancePage() {
  if (!(await isAuthenticated())) redirect("/login");
  const forecast = threeStatementEnabled() ? await pageAccess("skill", "finance.three-statement-forecast") : null;
  const update = companyUpdateEnabled() ? await pageAccess("skill", "research.company-update") : null;
  const onepager = companyOnepagerEnabled() ? await pageAccess("skill", "research.company-onepager") : null;
  const factAccess = await Promise.all(SKILLS.map(async skill => ({ skill, enabled: financialFactsEnabled(skill), access: financialFactsEnabled(skill) ? await pageAccess("skill", skill) : null })));
  const allowedSkills = factAccess.filter(s=>s.enabled && s.access?.ok).map(s=>s.skill);
  const reviewAccess=await Promise.all(REVIEW_SKILLS.map(async skill=>({skill,enabled:portfolioReviewEnabled(skill),access:portfolioReviewEnabled(skill)?await pageAccess("skill",skill):null})));
  const reviewAllowed=reviewAccess.filter(s=>s.enabled&&s.access?.ok).map(s=>s.skill);
  return <main className="mx-auto max-w-6xl px-6 py-10">
    <nav aria-label="金融工作台导航" className="flex flex-wrap gap-5 text-sm"><Link href="/">模型目录</Link><Link href="/skills">Skill Hub</Link><Link href="/history">运行历史</Link><Link href="/diligence">已有公司尽调</Link></nav>
    <h1 className="mt-8 text-3xl font-semibold">金融工作台</h1>
    <FinanceNavigation />
    {reviewAllowed.length>0 && <PortfolioReview allowedSkills={reviewAllowed}/>}
    {reviewAccess.filter(s=>s.enabled&&!s.access?.ok).map(s=><p key={s.skill}>{s.skill}：未授权 · 需要对应 Skill grant</p>)}
    {allowedSkills.length > 0 && <FinancialFacts allowedSkills={allowedSkills} />}
    {factAccess.filter(s=>s.enabled && !s.access?.ok).map(s=><p key={s.skill}>{s.skill}：未授权 · 需要对应 Skill grant</p>)}
    {forecast && (forecast.ok ? <ThreeStatement /> : <p>三表预测：未授权 · 需要 finance.three-statement-forecast Skill grant</p>)}
    <div id="company">
    {update && (update.ok ? <CompanyUpdate /> : <p>公司跟踪更新：未授权 · 需要 research.company-update Skill grant</p>)}
    {onepager && (onepager.ok ? <CompanyOnePager /> : <p>公司一页纸：未授权 · 需要 research.company-onepager Skill grant</p>)}
    </div>
  </main>;
}
