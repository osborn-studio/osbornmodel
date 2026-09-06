import { expect, it } from 'vitest';
import { RESEARCH_METHODS } from '../../../research-backend/src/finance-lab-v2/methods';
import { researchLabels } from '../../components/finance-lab-v2/researchLabels';
it('gives every required research topic a Chinese display label without changing its identity', () => {
 const ids = Object.values(RESEARCH_METHODS).flatMap(m => m.obligations);
 expect(Object.keys(researchLabels).sort()).toEqual([...new Set(ids)].sort());
 for (const id of ids) expect(researchLabels[id]).toMatch(/[\u4e00-\u9fff]/);
});
