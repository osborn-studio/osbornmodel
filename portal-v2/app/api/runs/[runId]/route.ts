import { authorizeFinanceRun } from '@/lib/runs/finance-access';
import { financeSkillForRun } from '@/lib/runs/finance-integrity';
import { authorizeFinanceLabHistory } from '@/lib/runs/finance-lab-access';
import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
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
    const financeLab = await authorizeFinanceLabHistory(detail, user.id);
    if (financeLab) return Response.json({ schemaVersion: '1.0.0', financeLab }, { headers: privateHeaders(id) });
    if (financeSkillForRun(detail)) {
      const history = await serverOwnerRunHistory();
      await authorizeFinanceRun(detail, user.id, (owner, id) => history.getOwn(owner, id));
    }
    return Response.json(
      { schemaVersion: "1.0.0", run: detail },
      { headers: privateHeaders(id) },
    );
  } catch (error) {
    return accessErrorResponse(error) ?? historyErrorResponse(error, id);
  }
}
