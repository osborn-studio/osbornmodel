import { redirect } from 'next/navigation';
import { AccessError, assertEntitled } from '@/lib/auth-server';
import EarningsQuality from '@/components/earnings-quality/EarningsQuality';
export const dynamic='force-dynamic';
export default async function EarningsQualityPage(){
 try{await assertEntitled('skill','finance.earnings-interpretation');}
 catch(error){
  if(error instanceof AccessError&&error.status===401)redirect('/login');
  if(error instanceof AccessError)return <main><h1>财报质量评测 · 需要授权</h1><p>当前账号没有财报解读权限，请联系管理员。</p><a href="/finance/lab">返回金融实验室</a></main>;
  throw error;
 }
 return <EarningsQuality/>;
}
