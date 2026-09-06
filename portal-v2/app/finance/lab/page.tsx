import { redirect } from 'next/navigation';
import { currentUser, fetchAccessContext } from '@/lib/auth-server';
import { supabaseServer } from '@/lib/supabase/server';
import { resolveEffectiveAccess } from '@/lib/access/authz';
import { EXTENDED_SKILLS, extendedEnabled } from '@/lib/finance-lab-v2/catalog';
import { financeRuntimeState } from '@/lib/playground/finance-flags';
import { FINANCE_CAPABILITIES } from '@/lib/playground/finance-registry';
import FinanceLab from '@/components/finance-lab/FinanceLab';
export const dynamic = 'force-dynamic';
export default async function FinanceLabPage({searchParams}:{searchParams:Promise<{skill?:string|string[];runId?:string|string[]}>}) {
 const user=await currentUser();
 if(!user)redirect('/login');
 const query=await searchParams;
 const enabledSkills=[...FINANCE_CAPABILITIES.filter(s=>financeRuntimeState(s.skillId).state==='available').map(s=>s.skillId),...EXTENDED_SKILLS.filter(s=>process.env.VERCEL==='1'&&extendedEnabled(s.id)).map(s=>s.id)];
 const {grants,memberships}=enabledSkills.length?await fetchAccessContext(await supabaseServer()):{grants:[],memberships:[]};
 const subject={userId:user.id,role:user.role,status:user.status};
 const allowedSkills=enabledSkills.filter(id=>resolveEffectiveAccess(grants,subject,'skill',id,memberships));
 const initialSkill=typeof query.skill==='string'?query.skill:undefined;
 const initialRunId=EXTENDED_SKILLS.some(s=>s.id===initialSkill)&&typeof query.runId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(query.runId)?query.runId:undefined;
 return <FinanceLab initialSkill={initialSkill} initialRunId={initialRunId} enabledSkills={enabledSkills} allowedSkills={allowedSkills}/>;
}
