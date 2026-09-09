import {
  resolveEffectiveAccess,
  resolveModelAccess,
  type AccessGrant,
  type AccessSubject,
  type CategoryMembership,
} from "@/lib/access/authz";
import { financeRuntimeState } from "@/lib/playground/finance-flags";
import { extendedEnabled, extendedSkill } from "@/lib/finance-lab-v2/catalog";
import type { SkillExperience } from "./catalog";
export type ExperienceState = "ready" | "locked" | "unavailable";
export type SkillCard = Pick<
  SkillExperience,
  | "id"
  | "title"
  | "description"
  | "category"
  | "route"
  | "input"
  | "output"
  | "dataNote"
  | "family"
> & { state: ExperienceState };
export function experienceState(
  skill: SkillExperience,
  subject: AccessSubject,
  grants: AccessGrant[],
  memberships: CategoryMembership[],
  env: Readonly<Record<string, string | undefined>>,
): ExperienceState {
  const enabled =
    skill.family === "finance"
      ? extendedSkill(skill.id)
        ? env.VERCEL === "1" && extendedEnabled(skill.id, env)
        : financeRuntimeState(skill.id, env).state === "available"
      : skill.requiredFlags.every((flag) => env[flag] === "true");
  if (!enabled) return "unavailable";
  const allowed =
    skill.access.kind === "session"
      ? subject.status === "active"
      : skill.access.kind === "atomic-model"
        ? resolveModelAccess(grants, subject, skill.access.id, memberships)
        : resolveEffectiveAccess(
            grants,
            subject,
            skill.access.kind,
            skill.access.id,
            memberships,
          );
  return allowed ? "ready" : "locked";
}
