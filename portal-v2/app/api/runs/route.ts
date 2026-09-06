import { savedUpdate } from '@/lib/finance-kernels/company-update/runtime';
import { companyUpdateEnabled } from '@/lib/playground/finance-flags';
import {reviewSkillForModel} from '@/lib/finance-kernels/portfolio-review/schema';
import {savedReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import {portfolioReviewEnabled} from '@/lib/playground/finance-flags';
import { factSkillForModel } from "@/lib/finance-kernels/financial-facts/schema";
import { savedFacts } from "@/lib/finance-kernels/financial-facts/runtime";
import { financialFactsEnabled } from "@/lib/playground/finance-flags";
import { NextRequest } from "next/server";
import { requireUser, assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { encodeRunCursor } from "@/lib/runs/history-store";
import { correlationId, privateHeaders, runHistoryEnabled } from "@/lib/runs/http";
import { consumeRunRateLimit, serverAdminRunHistory, serverOwnerRunHistory } from "@/lib/runs/server";
import { adminPurpose, historyErrorResponse, parseRunHistoryQuery } from "./_lib";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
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
    if (!await consumeRunRateLimit(user.id, "list")) {
      return Response.json(
        { code: "RATE_LIMITED", error: "请求过于频繁，请稍后再试", correlationId: id, retriable: true },
        { status: 429, headers: privateHeaders(id) },
      );
    }
    const query = parseRunHistoryQuery(request.nextUrl.searchParams);
    const items = user.role === "admin"
      ? await serverAdminRunHistory().listAdmin(
        user.id, adminPurpose(request.nextUrl.searchParams), id, query,
      )
      : await (await serverOwnerRunHistory()).listOwn(query);
    const page = items.slice(0, query.limit);
    const nextCursor = items.length > query.limit && page.length > 0
      ? encodeRunCursor(page[page.length - 1])
      : null;
    const visiblePage = [];
    for (const item of page) {
      if(item.modelId==='finance-company-update'){
        if(item.userId!==user.id||!companyUpdateEnabled())continue;
        try{await assertEntitled('skill','research.company-update');}catch{continue;}
        const detail=await (await serverOwnerRunHistory()).getOwn(user.id,item.id);if(!detail)continue;
        await savedUpdate(detail,user.id,async(owner,id)=>(await serverOwnerRunHistory()).getOwn(owner,id));
        visiblePage.push({...item,resultDisplaySummary:detail.resultDisplaySummary});continue;
      }
      const reviewSkill=reviewSkillForModel(item.modelId);
      if(reviewSkill){
        if(item.userId!==user.id || !portfolioReviewEnabled(reviewSkill))continue;
        try {await assertEntitled('skill',reviewSkill);} catch {continue;}
        const detail=await (await serverOwnerRunHistory()).getOwn(user.id,item.id);
        if(!detail)continue;
        await savedReview(detail,user.id,reviewSkill);
        visiblePage.push({...item,resultDisplaySummary:detail.resultDisplaySummary});continue;
      }
      const skill = factSkillForModel(item.modelId);
      if (!skill) { visiblePage.push(item); continue; }
      // F4 remains owner-only, even in the legacy administrative index.
      if (item.userId !== user.id || !financialFactsEnabled(skill)) continue;
      try { await assertEntitled("skill", skill); } catch { continue; }
      const detail = await (await serverOwnerRunHistory()).getOwn(user.id, item.id);
      if (!detail) continue;
      await savedFacts(detail, user.id, skill);
      visiblePage.push({ ...item, resultDisplaySummary: detail.resultDisplaySummary });
    }
    return Response.json(
      { schemaVersion: "1.0.0", items: visiblePage, nextCursor, scope: user.role === "admin" ? "all" : "self" },
      { headers: privateHeaders(id) },
    );
  } catch (error) {
    return historyErrorResponse(error, id);
  }
}
