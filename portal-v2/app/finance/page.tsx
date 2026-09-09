import { redirect } from 'next/navigation';
import { financeDestination } from '@/lib/experience/catalog';
export default async function FinanceIndex({searchParams}:{searchParams:Promise<{skill?:string|string[];runId?:string|string[]}>}){const query=await searchParams;redirect(financeDestination(query.skill,query.runId));}
