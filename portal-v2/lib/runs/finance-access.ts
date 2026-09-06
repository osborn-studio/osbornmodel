import { assertEntitled } from '@/lib/auth-server';
import { financeRuntimeState } from '@/lib/playground/finance-flags';
import type { RunDetail } from './history';
import { FINANCE_MODELS, financeSkillForRun, FinanceIntegrityError, verifyFinanceRun } from './finance-integrity';

/** Recheck the exact current grant on every read, replay and event, including admins. */
export async function authorizeFinanceRun(run: RunDetail, owner: string, getOwn: (owner: string, id: string) => Promise<RunDetail | null>) {
  const skill = financeSkillForRun(run);
  if (!skill) return false;
  if (run.userId !== owner) throw new FinanceIntegrityError(404, 'Run not found');
  await assertEntitled('skill', skill);
  if (run.skillId !== skill || run.modelId !== FINANCE_MODELS[skill]) throw new FinanceIntegrityError(404, 'Run not found');
  if (financeRuntimeState(skill).state !== 'available') throw new FinanceIntegrityError(503, 'Finance capability disabled');
  await verifyFinanceRun(run, owner, getOwn);
  return true;
}
