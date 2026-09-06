import { CompsError } from '@/lib/finance-kernels/trading-comps/runtime';
import { OnePagerError } from '@/lib/finance-kernels/company-onepager/runtime';
import { ForecastError } from '@/lib/finance-kernels/three-statement/runtime';
import { FactsError } from '@/lib/finance-kernels/financial-facts/runtime';
import { FinanceIntegrityError } from '@/lib/runs/finance-integrity';
import {UpdateError} from '@/lib/finance-kernels/company-update/runtime';
import {ReviewError} from '@/lib/finance-kernels/portfolio-review/runtime';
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
    const eventStore = await serverTrialEventStore();
    // Owner/per-skill checks in the composition boundary precede body parsing.
    const own = await eventStore.getOwn(user.id, runId);
    if (!own || own.userId !== user.id || own.id !== runId) return Response.json({ error: "运行记录不存在" }, { status: 404, headers });
    if (Number(request.headers.get("content-length")) > 8192) return Response.json({ error: "事件内容过长" }, { status: 413, headers });
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ error: "无效 JSON" }, { status: 400, headers });
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 8192) { await reader.cancel(); return Response.json({ error: "事件内容过长" }, { status: 413, headers }); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let raw: string;
    try { raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return Response.json({ error: "无效 JSON" }, { status: 400, headers }); }
    let input: unknown;
    try { input = JSON.parse(raw); } catch { return Response.json({ error: "无效 JSON" }, { status: 400, headers }); }
    const result = await recordTrialEvent(eventStore, user.id, runId, input);
    if (result.artifact !== null) {
      return new Response(result.artifact, { headers: { ...headers, "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-type": result.event.payload.kind === "export" && result.event.payload.format === "csv" ? "text/csv; charset=utf-8" : result.event.payload.kind === "export" && result.event.payload.format === "html" ? "text/html; charset=utf-8" : "application/json", "content-disposition": `attachment; filename="run-${runId}.${result.event.payload.kind === "export" ? result.event.payload.format : "json"}"` } });
    }
    return Response.json({ eventId: result.event.eventId, runId }, { headers });
  } catch (error) {
    const access = accessErrorResponse(error);
    if (access) return access;
    return Response.json({ error: (error instanceof CompsError || error instanceof OnePagerError || error instanceof ForecastError || error instanceof FactsError || error instanceof FinanceIntegrityError || error instanceof UpdateError || error instanceof TrialEventError || error instanceof ReviewError) ? error.message : "运行事件保存失败，请重试" }, { status: (error instanceof CompsError || error instanceof OnePagerError || error instanceof ForecastError || error instanceof FactsError || error instanceof FinanceIntegrityError || error instanceof UpdateError || error instanceof TrialEventError || error instanceof ReviewError) ? error.status : 503, headers });
  }
}
