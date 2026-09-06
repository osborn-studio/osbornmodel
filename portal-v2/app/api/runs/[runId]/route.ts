import { savedUpdate } from '@/lib/finance-kernels/company-update/runtime';
import { companyUpdateEnabled } from '@/lib/playground/finance-flags';
import {isReviewSkill,reviewSkillForModel} from '@/lib/finance-kernels/portfolio-review/schema';
import {savedReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import {portfolioReviewEnabled} from '@/lib/playground/finance-flags';
import { factSkillForModel } from "@/lib/finance-kernels/financial-facts/schema";
import { savedFacts } from "@/lib/finance-kernels/financial-facts/runtime";
import { financialFactsEnabled } from "@/lib/playground/finance-flags";
import { NextRequest } from "next/server";
import { requireUser, assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { correlationId, privateHeaders, runHistoryEnabled } from "@/lib/runs/http";
import { consumeRunRateLimit, serverAdminRunHistory, serverOwnerRunHistory } from "@/lib/runs/server";
import { HistoryError } from "@/lib/runs/history";
import { adminPurpose, historyErrorResponse, validRunId } from "../_lib";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(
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
  if (!runHistoryEnabled()) {
    return Response.json(
      { code: "RUN_HISTORY_DISABLED", error: "运行历史功能尚未启用", correlationId: id, retriable: false },
      { status: 503, headers: privateHeaders(id) },
    );
  }
  try {
    if (!await consumeRunRateLimit(user.id, "detail")) {
      return Response.json(
        { code: "RATE_LIMITED", error: "请求过于频繁，请稍后再试", correlationId: id, retriable: true },
        { status: 429, headers: privateHeaders(id) },
      );
    }
    const { runId } = await params;
    if (!validRunId(runId)) throw new HistoryError("RUN_NOT_FOUND", 404, "运行记录不存在", false);
    const detail = user.role === "admin"
      ? await serverAdminRunHistory().getAdmin(
        user.id, runId, adminPurpose(request.nextUrl.searchParams), id,
      )
      : await (await serverOwnerRunHistory()).getOwn(user.id, runId);
    if (!detail) throw new HistoryError("RUN_NOT_FOUND", 404, "运行记录不存在", false);
    if(detail.modelId==='finance-company-update'||detail.skillId==='research.company-update'){
      await assertEntitled('skill','research.company-update');
      if(!companyUpdateEnabled())return Response.json({error:'Company update disabled'},{status:503});
      await savedUpdate(detail,user.id,async(owner,id)=>(await serverOwnerRunHistory()).getOwn(owner,id));
    }
    const reviewSkill=reviewSkillForModel(detail.modelId) ?? (isReviewSkill(detail.skillId)?detail.skillId:null);
    if(reviewSkill){await assertEntitled('skill',reviewSkill);if(!portfolioReviewEnabled(reviewSkill))return Response.json({error:'Portfolio review disabled'},{status:503});await savedReview(detail,user.id,reviewSkill);}
    const skill = factSkillForModel(detail.modelId);
    if (skill) {
      await assertEntitled("skill", skill);
      if (!financialFactsEnabled(skill)) return Response.json({ error: "Financial facts disabled" }, { status: 503, headers: privateHeaders(id) });
      await savedFacts(detail, user.id, skill);
    }
    return Response.json(
      { schemaVersion: "1.0.0", run: detail },
      { headers: privateHeaders(id) },
    );
  } catch (error) {
    return accessErrorResponse(error) ?? historyErrorResponse(error, id);
  }
}
