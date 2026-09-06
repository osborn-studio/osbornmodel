/** Pure exact candidate mapping for navigation/auth/telemetry; not an executable-model registry. */
import { EXTENDED_SKILLS } from '@/lib/finance-lab-v2/catalog';
const calculationIds: Record<string, string> = {
  'equity.dcf-workbook': 'finance-lab-v2-dcf',
  'finance.sensitivity-analysis': 'finance-lab-v2-sensitivity',
  'equity.candlestick-analysis': 'finance-lab-v2-candlestick',
  'finance.macro-tracker': 'finance-lab-v2-macro-tracker',
  'equity.stock-monitoring': 'finance-lab-v2-stock-monitoring',
};
export const FINANCE_LAB_MODELS = EXTENDED_SKILLS.map(skill => ({ id: skill.kind === 'calculation' ? calculationIds[skill.id] : `finance-lab-research-${skill.id.replaceAll('.', '-')}`, skillId: skill.id, name: skill.title, kind: skill.kind }));
export const financeLabModel = (id: string) => FINANCE_LAB_MODELS.find(model => model.id === id);
export const financeLabRunModel = (run: { modelId: string; skillId?: string | null }) => financeLabModel(run.modelId) ?? FINANCE_LAB_MODELS.find(model => model.skillId === run.skillId);
export function financeLabRunLink(run: { id: string; modelId: string }): string | null {
  const model = financeLabModel(run.modelId);
  if (!model || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(run.id)) return null;
  return `/finance/lab?skill=${encodeURIComponent(model.skillId)}&runId=${encodeURIComponent(run.id)}`;
}
export const financeLabActionLabel = (kind: 'research' | 'calculation') => kind === 'research' ? '在实验室查看报告 / 重新分析（非确定性重放）' : '在实验室查看计算 / 确定性重放';
