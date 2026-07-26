import type { JobStorage } from "../db";
import type { LlmProvider, SearchProvider } from "../providers/types";
import type { Entity } from "./entity";
import { assembleReport } from "./report";
import { draftSection, type SectionDraft } from "./research";
import type { SectionPlan } from "./sections";
import { verifySection, type VerifyResult } from "./verify";
import { getTask } from "../tasks/registry";

export interface PipelineDeps {
  db: JobStorage;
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
    db.updateJob(jobId, { status: "running", stage: "plan" });
    const task = getTask(job.task_type);
    if (!task) throw new Error(`未知研究任务类型：${job.task_type}`);
    const input = job.input_json ? (JSON.parse(job.input_json) as Record<string, unknown>) : {};
    const { units: plans, report } = await task.plan(input, { primary, verifier, search });
    // draftSection/verifySection（不改）仍以 Entity 描述研究对象；用 report 元数据构造合成实体。
    const entity: Entity = {
      canonicalName: report.title,
      listed: false,
      summary: report.subtitle,
      isManufacturing: false,
      ambiguous: false,
    };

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
    const html = assembleReport({
      title: report.title,
      subtitle: report.subtitle,
      notices: report.notices,
      sections: verified,
      generatedAt: new Date(now()).toISOString().slice(0, 10),
    });
    db.saveReport(jobId, html);
    db.updateJob(jobId, { status: "done", stage: "report", progress: plans.length });
  } catch (e) {
    db.updateJob(jobId, { status: "failed", error: msg(e) });
  }
}
