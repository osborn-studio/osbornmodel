import { savedUpdate } from '@/lib/finance-kernels/company-update/runtime';
import { companyUpdateEnabled } from '@/lib/playground/finance-flags';
import {isReviewSkill,reviewSkillForModel} from '@/lib/finance-kernels/portfolio-review/schema';
import {savedReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import {portfolioReviewEnabled} from '@/lib/playground/finance-flags';
import { factSkillForModel } from "@/lib/finance-kernels/financial-facts/schema";
import { financialFactsEnabled } from "@/lib/playground/finance-flags";
import { NextRequest } from "next/server";
import { assertEntitled, requireUser, accessErrorResponse } from "@/lib/auth-server";
import { replayRun, HistoryError } from "@/lib/runs/history";
import { correlationId, privateHeaders, runHistoryEnabled, runReplayEnabled } from "@/lib/runs/http";
import { consumeRunRateLimit, serverOwnerRunHistory, serverRunStore } from "@/lib/runs/server";
import { historyErrorResponse, validRunId } from "../../_lib";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const id = correlationId(request);
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    const response = accessErrorResponse(error);
    return response ?? historyErrorResponse(error, id);
  }
  if (!runHistoryEnabled() || !runReplayEnabled()) {
    return Response.json(
      { code: "RUN_REPLAY_DISABLED", error: "运行重放功能尚未启用", correlationId: id, retriable: false },
      { status: 503, headers: privateHeaders(id) },
    );
  }
  try {
    if (!await consumeRunRateLimit(user.id, "replay")) {
      return Response.json(
        { code: "RATE_LIMITED", error: "重放请求过于频繁，请稍后再试", correlationId: id, retriable: true },
        { status: 429, headers: privateHeaders(id) },
      );
    }
    const { runId } = await params;
    if (!validRunId(runId)) throw new HistoryError("RUN_NOT_FOUND", 404, "运行记录不存在", false);
    // Even Admin can replay only a run owned by its own authenticated identity.
    // Cross-owner Admin visibility is inspection-only and purpose-audited.
    const original = await (await serverOwnerRunHistory()).getOwn(user.id, runId);
    if (!original) throw new HistoryError("RUN_NOT_FOUND", 404, "运行记录不存在", false);
    if(original.modelId==='finance-company-update'||original.skillId==='research.company-update'){
      await assertEntitled('skill','research.company-update');
      if(!companyUpdateEnabled())return Response.json({error:'Company update disabled'},{status:503});
      await savedUpdate(original,user.id,async(owner,id)=>(await serverOwnerRunHistory()).getOwn(owner,id));
      return Response.json({error:'Replay this retained run in the company update workbench'},{status:409});
    }
    const reviewSkill=reviewSkillForModel(original.modelId) ?? (isReviewSkill(original.skillId)?original.skillId:null);
    if(reviewSkill){await assertEntitled('skill',reviewSkill);if(!portfolioReviewEnabled(reviewSkill))return Response.json({error:'Portfolio review disabled'},{status:503});await savedReview(original,user.id,reviewSkill);return Response.json({error:'Replay this retained run in its finance workbench'},{status:409});}
    const skill = factSkillForModel(original.modelId);
    if (skill) {
      await assertEntitled("skill", skill);
      return Response.json({ error: financialFactsEnabled(skill) ? "Replay this saved run in its finance workbench" : "Financial facts disabled" }, { status: financialFactsEnabled(skill) ? 409 : 503, headers: privateHeaders(id) });
    }
    await assertEntitled("model", original.modelId);
    const body = await request.json().catch(() => null);
    const idempotencyKey = body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).idempotencyKey
      : null;
    if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:\-]{8,128}$/.test(idempotencyKey)) {
      return Response.json(
        { code: "IDEMPOTENCY_KEY_REQUIRED", error: "必须提供有效 idempotencyKey", correlationId: id, retriable: false },
        { status: 400, headers: privateHeaders(id) },
      );
    }
    const result = await replayRun({
      original,
      userId: user.id,
      idempotencyKey,
      correlationId: id,
      store: serverRunStore(),
    });
    return Response.json(result, { status: 201, headers: privateHeaders(id) });
  } catch (error) {
    const response = accessErrorResponse(error);
    return response ?? historyErrorResponse(error, id);
  }
}
