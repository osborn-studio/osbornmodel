import { notFound, redirect } from 'next/navigation';
import { skillDestination } from '@/lib/experience/catalog';
export default async function SkillDetail({params}:{params:Promise<{id:string}>}) {
  const destination=skillDestination((await params).id);
  if(!destination)notFound();
  redirect(destination);
}
