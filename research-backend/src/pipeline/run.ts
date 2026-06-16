import type { Db } from "../db";
import type { LlmProvider, SearchProvider } from "../providers/types";
import { resolveEntity } from "./entity";
import { assembleReport } from "./report";
import { draftSection, type SectionDraft } from "./research";
import { buildPlan, type SectionPlan } from "./sections";
import { verifySection, type VerifyResult } from "./verify";

export interface PipelineDeps {
  db: Db;
  primary: LlmProvider;
  verifier: LlmProvider;
  search: SearchProvider | undefined;
  jobTimeoutMs: number;
  now?: () => number;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function degraded(plan: SectionPlan, note: string): SectionDraft {
  return { idx: plan.idx, title: plan.title, draftMd: `> ⚠ ${note}`, citations: [], degraded: true };
}

export async function runJob(jobId: string, deps: PipelineDeps): Promise<void> {
  const { db, primary, verifier, search } = deps;
  const now = deps.now ?? Date.now;
  const deadline = now() + deps.jobTimeoutMs;
  const job = db.getJob(jobId);
  if (!job) return;

  try {
    db.updateJob(jobId, { status: "running", stage: "entity" });
    const entity = await resolveEntity(job.company, job.notes ?? undefined, primary, search);

    db.updateJob(jobId, { stage: "plan" });
    const plans = buildPlan(entity.canonicalName, entity.isManufacturing);

    db.updateJob(jobId, { stage: "research" });
    const drafts: SectionDraft[] = [];
    for (const plan of plans) {
      let draft: SectionDraft;
      if (now() > deadline) {
        draft = degraded(plan, "任务超时，该章节未能完成，需人工补充");
      } else {
        try {
          draft = await draftSection(plan, entity, primary, search);
        } catch {
          try {
            draft = await draftSection(plan, entity, primary, search); // 重试 1 次
          } catch (e) {
            draft = degraded(plan, `检索/起草失败（${msg(e)}），需人工补充`);
          }
        }
      }
      drafts.push(draft);
      db.saveSection({
        job_id: jobId, idx: draft.idx, title: draft.title, draft_md: draft.draftMd,
        verify_status: null, verify_notes: null, citations_json: JSON.stringify(draft.citations),
      });
      db.updateJob(jobId, { progress: drafts.length });
    }

    db.updateJob(jobId, { stage: "verify" });
    const verified: Array<SectionDraft & { verify: VerifyResult }> = [];
    for (const draft of drafts) {
      let v: VerifyResult;
      if (draft.degraded) v = { status: "missing", notes: "该章节未能获取" };
      else if (now() > deadline) v = { status: "low-confidence", notes: "任务超时，未完成交叉校验" };
      else {
        try {
          v = await verifySection(draft, entity, verifier);
        } catch {
          v = { status: "low-confidence", notes: "校验调用失败，按低置信处理" };
        }
      }
      verified.push({ ...draft, verify: v });
      db.saveSection({
        job_id: jobId, idx: draft.idx, title: draft.title, draft_md: draft.draftMd,
        verify_status: v.status, verify_notes: v.notes, citations_json: JSON.stringify(draft.citations),
      });
    }

    db.updateJob(jobId, { stage: "report" });
    const subtitleBits = [entity.summary, entity.ticker, entity.website].filter(Boolean) as string[];
    const notices = entity.ambiguous && entity.note ? [`主体歧义：${entity.note}`] : [];
    const html = assembleReport({
      title: entity.canonicalName,
      subtitle: subtitleBits.join(" · "),
      notices,
      sections: verified, generatedAt: new Date(now()).toISOString().slice(0, 10),
    });
    db.saveReport(jobId, html);
    db.updateJob(jobId, { status: "done", stage: "report", progress: plans.length });
  } catch (e) {
    db.updateJob(jobId, { status: "failed", error: msg(e) });
  }
}
