// Hermetic provider fixture for SQL contract rehearsal; never a cloud/model quality claim.
import { randomUUID } from 'node:crypto';
import { runGroundedResearch } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/engine';
import { RESEARCH_METHODS, type ResearchSkillId } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/methods';
import { hashValue } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/evidence';
import { getResearchSample } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/samples';
import { createResearchRetention } from '../../lib/finance-lab-v2/research-retention/service';
import type { RecordRunInput } from '../../lib/runs/service';

export async function researchSqlFixture(skillId: ResearchSkillId, ownerId: string): Promise<RecordRunInput> {
  const sample = getResearchSample(skillId);
  const input = { skillId, mode: 'sample', packet: sample.packet, derivedFromSampleId: sample.sampleId };
  const document = sample.packet.documents[0];
  const facts = [{ id: 'f1', entity: sample.packet.entity, metric: 'supplied_text_excerpt', value: document.text.slice(0, 160), unit: 'text', currency: 'XXX', period: document.date, basis: 'supplied synthetic document', role: 'qualitative', evidence: [{ sourceId: document.id, locator: document.locator, quote: document.text.slice(0, 160) }] }];
  const items = RESEARCH_METHODS[skillId].obligations.map((kind, i) => ({ id: `a${i}`, kind, statement: '本地数据库合同测试：资料尚未抽取，无法建立实质判断。', label: 'inference', factIds: [], calculationIds: [], assumptionIds: [], counterevidenceFactIds: [], falsifier: '补充经审核的事实和相关计算后重新分析。', availability: 'unavailable', missingEvidence: ['本测试不模拟真实模型提取。'] }));
  let calls = 0;
  const result = await runGroundedResearch(input, {
    primary: { name: 'hermetic-sql-fixture', model: 'not-a-real-model', generate: async () => JSON.stringify(calls++ ? { items, assumptions: [], missingEvidence: ['本地合同测试不提供研究结论。'] } : { facts, missingEvidence: ['未抽取实质财务事实。'], sourceWarnings: [] }) },
    verifier: { name: 'hermetic-sql-review-fixture', model: 'not-a-real-reviewer', generate: async request => JSON.stringify({ sourceSafety: 'safe', sourceWarnings: [], findings: (JSON.parse(request.prompt).targetIds as string[]).map(targetId => ({ targetId, verdict: 'uncertain', reason: '仅测试合同，不构成人工核查。', sourceIds: [document.id] })), rubric: RESEARCH_METHODS[skillId].obligations.map(kind => ({ kind, verdict: 'insufficient-evidence', reason: '未提供已抽取事实。' })) }) },
  });
  const body = { schema: 'finance-research-artifact/v2', jobId: randomUUID(), ownerId, skillId, version: '2.0.0-supplied-source', input, inputHash: hashValue(input), status: 'done', result };
  const artifact = { ...body, artifactHash: hashValue(body), reportAvailable: true };
  let captured: RecordRunInput | undefined;
  const stop = new Error('LOCAL_SQL_CAPTURE_ONLY');
  const retention = createResearchRetention({
    runs: { async findByIdempotency() { return null; }, async probeActiveVersion() { return '2.0.0'; }, async record(value) { captured = value; throw stop; } },
    history: { async getOwn() { return null; }, async listOwn() { return []; } },
    events: { async append() {} },
  });
  try { await retention.retain(ownerId, skillId, artifact); } catch (error) { if (!captured) throw error; }
  if (!captured) throw new Error('No real retention record was captured');
  return captured;
}
