import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { currentUser, fetchAccessContext } from "@/lib/auth-server";
import { supabaseServer } from "@/lib/supabase/server";
import { SKILL_EXPERIENCES } from "./catalog";
import { experienceState, type SkillCard } from "./availability";
export const loadExperiences = cache(async () => {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { grants, memberships } = await fetchAccessContext(
    await supabaseServer(),
  );
  const subject = { userId: user.id, role: user.role, status: user.status };
  return SKILL_EXPERIENCES.map(({ access, requiredFlags, ...skill }) => ({
    ...skill,
    state: experienceState(
      { ...skill, access, requiredFlags },
      subject,
      grants,
      memberships,
      process.env,
    ),
  })) satisfies SkillCard[];
});
