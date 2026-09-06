import { redirect } from 'next/navigation';
import { isAuthenticated } from '@/lib/auth-server';
import { pageAccess } from '@/lib/access/page-guard';
import { financeRuntimeState } from '@/lib/playground/finance-flags';
import { FINANCE_CAPABILITIES } from '@/lib/playground/finance-registry';
import FinanceLab from '@/components/finance-lab/FinanceLab';
export const dynamic = 'force-dynamic';
export default async function FinanceLabPage({searchParams}:{searchParams:Promise<{skill?:string|string[]}>}) {
 if(!await isAuthenticated())redirect('/login');
 const query=await searchParams;
 const enabledSkills=FINANCE_CAPABILITIES.filter(s=>financeRuntimeState(s.skillId).state==='available').map(s=>s.skillId);
 const grants=await Promise.all(enabledSkills.map(async id=>({id,ok:(await pageAccess('skill',id)).ok})));
 return <FinanceLab initialSkill={typeof query.skill==='string'?query.skill:undefined} enabledSkills={enabledSkills} allowedSkills={grants.filter(g=>g.ok).map(g=>g.id)}/>;
}
