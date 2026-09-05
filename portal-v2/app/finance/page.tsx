import { companyOnepagerEnabled } from "@/lib/playground/finance-flags";
import { pageAccess } from "@/lib/access/page-guard";
import CompanyOnePager from "@/components/company-research/CompanyOnePager";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth-server";
import { FinanceNavigation } from "@/components/FinanceNavigation";
export const dynamic = "force-dynamic";
export default async function FinancePage() {
  if (!(await isAuthenticated())) redirect("/login");
  const onepager = companyOnepagerEnabled() ? await pageAccess("skill", "research.company-onepager") : null;
  return <main className="mx-auto max-w-6xl px-6 py-10">
    <nav aria-label="金融工作台导航" className="flex flex-wrap gap-5 text-sm"><Link href="/">模型目录</Link><Link href="/skills">Skill Hub</Link><Link href="/history">运行历史</Link><Link href="/diligence">已有公司尽调</Link></nav>
    <h1 className="mt-8 text-3xl font-semibold">金融工作台</h1>
    <FinanceNavigation />
    {onepager && (onepager.ok ? <CompanyOnePager /> : <p>公司一页纸：未授权 · 需要 research.company-onepager Skill grant</p>)}
  </main>;
}
