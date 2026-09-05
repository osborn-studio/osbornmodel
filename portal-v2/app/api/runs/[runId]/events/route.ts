import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { correlationId, privateHeaders, runHistoryEnabled } from "@/lib/runs/http";
import { consumeRunRateLimit, serverTrialEventStore } from "@/lib/runs/server";
import { recordTrialEvent, TrialEventError } from "@/lib/runs/trial-events";
import { validRunId } from "../../_lib";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const headers = privateHeaders(correlationId(request));
  try {
    const user = await requireUser();
    if (!runHistoryEnabled() || process.env.FINANCE_TRIAL_EVENTS_ENABLED !== "true") return Response.json({ error: "运行历史功能尚未启用" }, { status: 503, headers });
    const { runId } = await params;
    if (!validRunId(runId)) return Response.json({ error: "运行记录不存在" }, { status: 404, headers });
    if (!await consumeRunRateLimit(user.id, "submit")) return Response.json({ error: "请求过于频繁" }, { status: 429, headers });
    const raw = await request.text();
    if (raw.length > 8192) return Response.json({ error: "事件内容过长" }, { status: 413, headers });
    let input: unknown;
    try { input = JSON.parse(raw); } catch { return Response.json({ error: "无效 JSON" }, { status: 400, headers }); }
    const result = await recordTrialEvent(await serverTrialEventStore(), user.id, runId, input);
    if (result.artifact !== null) {
      return new Response(result.artifact, { headers: { ...headers, "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-type": result.event.payload.kind === "export" && result.event.payload.format === "csv" ? "text/csv; charset=utf-8" : result.event.payload.kind === "export" && result.event.payload.format === "html" ? "text/html; charset=utf-8" : "application/json", "content-disposition": `attachment; filename="run-${runId}.${result.event.payload.kind === "export" ? result.event.payload.format : "json"}"` } });
    }
    return Response.json({ eventId: result.event.eventId, runId }, { headers });
  } catch (error) {
    const access = accessErrorResponse(error);
    if (access) return access;
    return Response.json({ error: error instanceof TrialEventError ? error.message : "运行事件保存失败，请重试" }, { status: error instanceof TrialEventError ? error.status : 503, headers });
  }
}
