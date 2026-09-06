import { authorizeFinanceRun } from '@/lib/runs/finance-access';
import { financeSkillForRun } from '@/lib/runs/finance-integrity';
import { financeLabRunModel } from '@/lib/runs/finance-lab-routing';
import { authorizeFinanceLabHistory } from '@/lib/runs/finance-lab-access';
import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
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
      if (financeLabRunModel(item)) {
        if (item.userId !== user.id) continue;
        const history = await serverOwnerRunHistory();
        const detail = await history.getOwn(user.id, item.id);
        if (!detail) continue;
        try { await authorizeFinanceLabHistory(detail, user.id); }
        catch (error) { if (accessErrorResponse(error)?.status === 403) continue; throw error; }
        // Do not leak unverified candidate artifact fields or display unchecked financial metrics.
        visiblePage.push({ id: item.id, userId: item.userId, modelId: item.modelId, modelName: financeLabRunModel(item)!.name, modelVersion: item.modelVersion, createdAt: item.createdAt, status: item.status, resultDisplaySummary: null, provenanceStatus: item.provenanceStatus, replayOfRunId: item.replayOfRunId, replayResult: item.replayResult });
        continue;
      }
      const skill = financeSkillForRun(item);
      if (!skill) { visiblePage.push(item); continue; }
      if (item.userId !== user.id) continue;
      const history = await serverOwnerRunHistory();
      const detail = await history.getOwn(user.id, item.id);
      if (!detail) continue;
      try {
        await authorizeFinanceRun(detail, user.id, (owner, id) => history.getOwn(owner, id));
      } catch (error) {
        const denied = accessErrorResponse(error);
        if (denied?.status === 403 || (error instanceof Error && 'status' in error && error.status === 503)) continue;
        throw error;
      }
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
