import { redirect } from 'next/navigation';
import { currentUser, fetchAccessContext } from '@/lib/auth-server';
import { supabaseServer } from '@/lib/supabase/server';
import { resolveEffectiveAccess } from '@/lib/access/authz';
import { EXTENDED_SKILLS, extendedEnabled } from '@/lib/finance-lab-v2/catalog';
import { financeRuntimeState } from '@/lib/playground/finance-flags';
import { FINANCE_CAPABILITIES } from '@/lib/playground/finance-registry';
import FinanceLab from '@/components/finance-lab/FinanceLab';
export const dynamic = 'force-dynamic';
export default async function FinanceLabPage({searchParams}:{searchParams:Promise<{skill?:string|string[]}>}) {
 const user=await currentUser();
 if(!user)redirect('/login');
 const query=await searchParams;
 const enabledSkills=[...FINANCE_CAPABILITIES.filter(s=>financeRuntimeState(s.skillId).state==='available').map(s=>s.skillId),...EXTENDED_SKILLS.filter(s=>process.env.VERCEL==='1'&&extendedEnabled(s.id)).map(s=>s.id)];
 const {grants,memberships}=enabledSkills.length?await fetchAccessContext(await supabaseServer()):{grants:[],memberships:[]};
 const subject={userId:user.id,role:user.role,status:user.status};
 const allowedSkills=enabledSkills.filter(id=>resolveEffectiveAccess(grants,subject,'skill',id,memberships));
 return <FinanceLab initialSkill={typeof query.skill==='string'?query.skill:undefined} enabledSkills={enabledSkills} allowedSkills={allowedSkills}/>;
}
