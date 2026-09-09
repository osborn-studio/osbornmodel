import SkillDirectory from "@/components/experience/SkillDirectory";
import { loadExperiences } from "@/lib/experience/server";
export const dynamic = "force-dynamic";
export default async function Home() {
  return <SkillDirectory skills={await loadExperiences()} />;
}
