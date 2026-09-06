import { redirect } from 'next/navigation';
import { isAuthenticated } from '@/lib/auth-server';
export const dynamic = 'force-dynamic';
export default async function FinancePage({searchParams}:{searchParams?:Promise<{skill?:string|string[]}>} = {}): Promise<never> {
 if(!await isAuthenticated())redirect('/login');
 const query=await searchParams;
 return redirect('/finance/lab'+(typeof query?.skill==='string'?'?skill='+encodeURIComponent(query.skill):''));
}
