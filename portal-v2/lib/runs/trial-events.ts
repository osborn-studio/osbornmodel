import { text as updateText } from '@/lib/finance-kernels/company-update';
import { savedUpdate } from '@/lib/finance-kernels/company-update/runtime';
import {outputCSV as reviewCSV} from '@/lib/finance-kernels/portfolio-review/csv';
import {isReviewSkill,reviewSkillForModel} from '@/lib/finance-kernels/portfolio-review/schema';
import {savedReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import { isFactSkill, factSkillForModel } from "@/lib/finance-kernels/financial-facts/schema";
import { savedFacts } from "@/lib/finance-kernels/financial-facts/runtime";
import { savedForecast } from "@/lib/finance-kernels/three-statement/runtime";
import { savedOnePager } from "@/lib/finance-kernels/company-onepager/runtime";
import { outputCSV } from "@/lib/finance-kernels/trading-comps/csv";
import { savedComps } from "@/lib/finance-kernels/trading-comps/runtime";
import type { RunDetail } from "./history";
import { financeLabRunModel } from './finance-lab-routing';
import { TrialEventInputSchema, TrialEventSchema, type TrialEvent } from "@/lib/playground/trial-contract";

export interface TrialEventStore {
  getOwn(userId: string, runId: string): Promise<RunDetail | null>;
  /** Raw owner read for the already-authorized update validator to walk immutable lineage. */
  getBaselineOwn?(userId:string,runId:string):Promise<RunDetail|null>;
  append(event: TrialEvent): Promise<void>;
}
export class TrialEventError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
/** Actor, timestamp and event id are server-derived. No cross-owner admin shortcut. */
export async function recordTrialEvent(store: TrialEventStore, actorId: string, runId: string, input: unknown) {
  const parsed = TrialEventInputSchema.safeParse(input);
  if (!parsed.success) throw new TrialEventError(400, "无效的运行事件");
  const run = await store.getOwn(actorId, runId);
  if (!run || run.id !== runId || run.userId !== actorId) throw new TrialEventError(404, "运行记录不存在");
  if (financeLabRunModel(run)) throw new TrialEventError(409, '请在 Finance Lab 核验保留结果后导出或反馈');
  const updateSkill=run.modelId==='finance-company-update'||run.skillId==='research.company-update';
  if(updateSkill && parsed.data.kind==='feedback' && parsed.data.comment)updateText(2000).parse(parsed.data.comment);
  const update=updateSkill?await savedUpdate(run,actorId,(owner,id)=>(store.getBaselineOwn??store.getOwn)(owner,id)):null;
  const reviewSkill=reviewSkillForModel(run.modelId) ?? (isReviewSkill(run.skillId)?run.skillId:null);
  if(reviewSkill)await savedReview(run,actorId,reviewSkill);
  const factSkill = factSkillForModel(run.modelId) ?? (isFactSkill(run.skillId) ? run.skillId : null);
  if (factSkill) await savedFacts(run, actorId, factSkill);
  if (!run.completedAt) throw new TrialEventError(409, "运行尚未完成");
  if (parsed.data.kind === "export" && (run.status !== "succeeded" || !run.result)) throw new TrialEventError(409, "该运行没有可导出的结果");
  if (parsed.data.kind === "export" && parsed.data.format === "html" && run.skillId !== "research.company-onepager" && run.skillId !== "finance.three-statement-forecast" && !factSkill && !reviewSkill && !updateSkill) throw new TrialEventError(400, "Unsupported export");
  const event = TrialEventSchema.parse({ eventId: crypto.randomUUID(), runId, actorId, occurredAt: new Date().toISOString(), payload: parsed.data });
  // Export means server prepared this saved artifact, not proof of a browser download.
  let artifact: string | null = null;
  if (parsed.data.kind === "export") {
    if(update){
      if(!['json','html'].includes(parsed.data.format))throw new TrialEventError(400,'Unsupported export');
      artifact=parsed.data.format==='html'?update.output.html:JSON.stringify(update,null,2);
    } else if (reviewSkill) {
      if(!['html','json','csv'].includes(parsed.data.format))throw new TrialEventError(400,'Unsupported export');
      const saved=await savedReview(run,actorId,reviewSkill);
      artifact=parsed.data.format==='html'?saved.output.html:parsed.data.format==='csv'?reviewCSV(saved):JSON.stringify(saved,null,2);
    } else if (factSkill) {
      if (parsed.data.format !== "html" && parsed.data.format !== "json") throw new TrialEventError(400, "Unsupported export");
      const saved = await savedFacts(run, actorId, factSkill);
      artifact = parsed.data.format === "html" ? saved.output.html : JSON.stringify(saved, null, 2);
    } else if (run.skillId === "finance.three-statement-forecast") {
      if (parsed.data.format !== "html" && parsed.data.format !== "json") throw new TrialEventError(400, "Unsupported export");
      const saved = await savedForecast(run, actorId);
      artifact = parsed.data.format === "html" ? saved.output.html : JSON.stringify(saved, null, 2);
    } else if (run.skillId === "research.company-onepager") {
      if (parsed.data.format !== "html" && parsed.data.format !== "json") throw new TrialEventError(400, "Unsupported export");
      const saved = await savedOnePager(run, actorId);
      artifact = parsed.data.format === "html" ? saved.output.html : JSON.stringify(saved, null, 2);
    } else if (parsed.data.format === "csv") {
      const saved = savedComps(run, actorId);
      artifact = outputCSV(runId, saved.input, saved.output);
    } else artifact = JSON.stringify(run, null, 2);
  }
  await store.append(event);
  return { event, artifact };
}
