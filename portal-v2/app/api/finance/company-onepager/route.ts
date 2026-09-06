import { FinanceIntegrityError, verifyFinanceRun } from '@/lib/runs/finance-integrity';
import { z } from "zod";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { consumeRunRateLimit, serverRunStore, serverOwnerRunHistory, serverTrialEventStore } from "@/lib/runs/server";
import { recordTrialEvent } from "@/lib/runs/trial-events";
import { OnePagerError, RequestSchema, companyOnepagerEnabled, normalizeRequest, executeOnePager, savedOnePager, validateReferences } from "@/lib/finance-kernels/company-onepager/runtime";
import { MAX_BYTES, MODEL_ID, SKILL_ID, sampleInput } from "@/lib/finance-kernels/company-onepager";
const headers = { "cache-control": "private, no-store" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function authorize() {
  const user = await assertEntitled("skill", SKILL_ID);
  if (!companyOnepagerEnabled()) throw new OnePagerError(503, "Company one-pager disabled");
  return user;
}
async function limit(userId: string, action: "submit" | "replay" | "list" | "detail") {
  if (!await consumeRunRateLimit(userId, action)) throw new OnePagerError(429, "Too many requests");
}
function failure(error: unknown) {
  const access = accessErrorResponse(error); if (access) return access;
  return Response.json({ error: (error instanceof OnePagerError || error instanceof FinanceIntegrityError) ? error.message : error instanceof z.ZodError ? "Invalid request schema" : "Run service unavailable" }, { status: (error instanceof OnePagerError || error instanceof FinanceIntegrityError) ? error.status : error instanceof z.ZodError ? 422 : 503, headers });
}
async function own(userId: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new OnePagerError(404, "Run not found");
  const run = await (await serverOwnerRunHistory()).getOwn(userId, id);
  if (!run) throw new OnePagerError(404, "Run not found");
  await verifyFinanceRun(run, userId, async (owner, id) => (await serverOwnerRunHistory()).getOwn(owner, id));
  const saved = await savedOnePager(run, userId);
  await validateReferences(saved.input, userId, async (owner, runId) => (await serverOwnerRunHistory()).getOwn(owner, runId));
  return run;
}
/** Stream bound also protects requests with no Content-Length. */
async function boundedJSON(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw new OnePagerError(413, "Request exceeds 32 KiB");
  const reader = request.body?.getReader(); if (!reader) throw new OnePagerError(400, "Missing body");
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { await reader.cancel(); throw new OnePagerError(413, "Request exceeds 32 KiB"); } chunks.push(value); }
  const all = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(all)); } catch { throw new OnePagerError(400, "Invalid JSON"); }
}
export async function GET(request: Request) {
  try {
    const user = await authorize(); const params = new URL(request.url).searchParams;
    await limit(user.id, params.has("runId") ? "detail" : "list");
    if ([...params.keys()].some(k => !['runId', 'sample'].includes(k) || params.getAll(k).length !== 1) || (params.has('runId') && params.has('sample')) || (params.has('sample') && params.get('sample') !== 'true')) throw new OnePagerError(422, 'Invalid query fields');
    if (params.get("sample") === "true") return Response.json({ input: sampleInput }, { headers });
    if (params.has("runId")) return Response.json(await savedOnePager(await own(user.id, params.get("runId")!), user.id), { headers });
    const items = await (await serverOwnerRunHistory()).listOwn({ modelId: MODEL_ID, from: null, to: null, cursor: null, limit: 25 });
    const runs = [];
    for (const item of items.filter(r => r.userId === user.id && r.modelId === MODEL_ID).slice(0, 25)) {
      const detail = await own(user.id, item.id);
      runs.push({ ...item, resultDisplaySummary: detail.resultDisplaySummary });
    }
    return Response.json({ runs }, { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const user = await authorize();
    // Consume submit before parsing: malformed requests cannot bypass the shared limit.
    await limit(user.id, "submit");
    const body = RequestSchema.parse(await boundedJSON(request));
    if (body.action === "feedback") {
      const run = await own(user.id, body.runId);
      const { event } = await recordTrialEvent(await serverTrialEventStore(), user.id, run.id, { kind: "feedback", rating: body.rating, comment: body.comment });
      return Response.json({ eventId: event.eventId, runId: run.id }, { headers });
    }
    if (body.action === "export") {
      const run = await own(user.id, body.runId); const saved = await savedOnePager(run, user.id);
      if (saved.output.status !== "succeeded") throw new OnePagerError(409, "Blocked run has no export");
      // Event and artifact both refer to the same retained owner-scoped run.
      await recordTrialEvent(await serverTrialEventStore(), user.id, run.id, { kind: "export", format: body.format });
      const artifact = body.format === "json" ? JSON.stringify(saved, null, 2) : saved.output.html;
      return new Response(artifact, { headers: { ...headers, "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-type": body.format === "json" ? "application/json" : "text/html; charset=utf-8", "content-disposition": `attachment; filename="onepager-${run.id}.${body.format}"` } });
    }
    let normalized; let original;
    if (body.action === "replay") {
      await limit(user.id, "replay"); original = await own(user.id, body.runId);
      const saved = await savedOnePager(original, user.id);
      normalized = { input: saved.input, mode: saved.trial.mode as "sample" | "upload" };
    } else {
      try { normalized = normalizeRequest(body); } catch (error) { if (error instanceof z.ZodError) throw error; throw new OnePagerError(422, error instanceof Error ? error.message : "Invalid facts"); }
    }
    const run = await executeOnePager({ userId: user.id, ...normalized, idempotencyKey: body.idempotencyKey, store: serverRunStore(), original, getReference: async (owner, id) => (await serverOwnerRunHistory()).getOwn(owner, id) });
    return Response.json(await savedOnePager(await own(user.id, run.id), user.id), { status: 201, headers });
  } catch (error) { return failure(error); }
}
