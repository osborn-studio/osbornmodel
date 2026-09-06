import type { JobStorageLike } from "../storage/port";
import type { LlmProvider, SearchProvider } from "../providers/types";
import type { Entity } from "./entity";
import { assembleReport } from "./report";
import { draftSection, type SectionDraft } from "./research";
import type { SectionPlan } from "./sections";
import { verifySection, type VerifyResult } from "./verify";
import { getTask } from "../tasks/registry";
import { financeSkillForTask, runFinanceLabJob } from "../tasks/finance-lab-v2";
import type { FinanceResearchPair } from '../providers/finance-research-pair';

export interface PipelineDeps {
  db: JobStorageLike;
  primary: LlmProvider;
  verifier: LlmProvider;
  financeResearch?: FinanceResearchPair;
  search: SearchProvider | undefined;
  jobTimeoutMs: number;
  now?: () => number;
  /**
   * RM-3A（codex review round 1 的 P1）：租约丢失 / 停机排水时触发。
   * 一旦 aborted，本次执行**不得再写任何业务数据** —— 否则一个僵尸 worker
   * 会把新 owner 已经写好的 section/report/status 盖掉。
   * 协作式取消：每个写点之前检查一次，尽快原地返回（不写终态、也不判失败，
   * 由队列决定重投）。
   */
  abort?: AbortSignal;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function degraded(plan: SectionPlan, note: string): SectionDraft {
  return { idx: plan.idx, title: plan.title, draftMd: `> ⚠ ${note}`, citations: [], degraded: true };
}

export async function runJob(jobId: string, deps: PipelineDeps): Promise<void> {
  const { db, primary, verifier, search } = deps;
  const now = deps.now ?? Date.now;
  const deadline = now() + deps.jobTimeoutMs;
  const job = await db.getJob(jobId);
  if (!job) return;

  /** 租约还在自己手里吗？false 表示本次执行的写权已经被收回，必须立刻收手。 */
  const lost = (): boolean => deps.abort?.aborted === true;

  if (lost()) return;

  if (financeSkillForTask(job.task_type)) {
    await runFinanceLabJob(job, deps);
    return;
  }

  try {
    await db.updateJob(jobId, { status: "running", stage: "plan" });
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

    if (lost()) return;
    await db.updateJob(jobId, { stage: "research" });
    const drafts: SectionDraft[] = [];
    for (const plan of plans) {
      if (lost()) return;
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
      if (lost()) return;
      await db.saveSection({
        job_id: jobId, idx: draft.idx, title: draft.title, draft_md: draft.draftMd,
        verify_status: null, verify_notes: null, citations_json: JSON.stringify(draft.citations),
      });
      await db.updateJob(jobId, { progress: drafts.length });
    }

    if (lost()) return;
    await db.updateJob(jobId, { stage: "verify" });
    const verified: Array<SectionDraft & { verify: VerifyResult }> = [];
    for (const draft of drafts) {
      if (lost()) return;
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
      if (lost()) return;
      await db.saveSection({
        job_id: jobId, idx: draft.idx, title: draft.title, draft_md: draft.draftMd,
        verify_status: v.status, verify_notes: v.notes, citations_json: JSON.stringify(draft.citations),
      });
    }

    if (lost()) return;
    await db.updateJob(jobId, { stage: "report" });
    const html = assembleReport({
      title: report.title,
      subtitle: report.subtitle,
      notices: report.notices,
      sections: verified,
      generatedAt: new Date(now()).toISOString().slice(0, 10),
    });
    if (lost()) return;
    await db.saveReport(jobId, html);
    await db.updateJob(jobId, { status: "done", stage: "report", progress: plans.length });
  } catch (e) {
    // 已经失去写权时连"失败"都不许写：那是新 owner 的地盘。
    if (lost()) return;
    await db.updateJob(jobId, { status: "failed", error: msg(e) });
  }
}
