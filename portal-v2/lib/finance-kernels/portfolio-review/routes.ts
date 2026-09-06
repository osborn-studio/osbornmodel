import { outputCSV } from './csv';
import { z } from "zod";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { consumeRunRateLimit, serverRunStore, serverOwnerRunHistory, serverTrialEventStore } from "@/lib/runs/server";
import { recordTrialEvent } from "@/lib/runs/trial-events";
import { ReviewError, RequestSchema, normalizeRequest, executeReview, savedReview } from "@/lib/finance-kernels/portfolio-review/runtime";
import { MAX_BYTES, modelId, type ReviewSkill, sampleInput } from "@/lib/finance-kernels/portfolio-review";
import { portfolioReviewEnabled } from "@/lib/playground/finance-flags";
const headers = { "cache-control": "private, no-store" };
export function reviewRoutes(skill: ReviewSkill) {
const SKILL_ID = skill, MODEL_ID = modelId(skill);
async function authorize() {
  const user = await assertEntitled("skill", SKILL_ID);
  if (!portfolioReviewEnabled(skill)) throw new ReviewError(503, "Portfolio and review capability disabled");
  return user;
}
async function limit(userId: string, action: "submit" | "replay" | "list" | "detail") {
  if (!await consumeRunRateLimit(userId, action)) throw new ReviewError(429, "Too many requests");
}
function failure(error: unknown) {
  const access = accessErrorResponse(error); if (access) return access;
  return Response.json({ error: error instanceof ReviewError ? error.message : error instanceof z.ZodError ? "Invalid request schema" : "Run service unavailable" }, { status: error instanceof ReviewError ? error.status : error instanceof z.ZodError ? 422 : 503, headers });
}
async function own(userId: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ReviewError(404, "Run not found");
  const run = await (await serverOwnerRunHistory()).getOwn(userId, id);
  if (!run) throw new ReviewError(404, "Run not found");
  await savedReview(run, userId, skill);
  return run;
}
/** Stream bound also protects requests with no Content-Length. */
async function boundedJSON(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw new ReviewError(413, "Request exceeds 64 KiB");
  const reader = request.body?.getReader(); if (!reader) throw new ReviewError(400, "Missing body");
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { await reader.cancel(); throw new ReviewError(413, "Request exceeds 64 KiB"); } chunks.push(value); }
  const all = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(all)); } catch { throw new ReviewError(400, "Invalid JSON"); }
}
async function GET(request: Request) {
  try {
    const user = await authorize(); const params = new URL(request.url).searchParams;
    await limit(user.id, params.has("runId") ? "detail" : "list");
    if ([...params.keys()].some(k => !['runId','sample'].includes(k) || params.getAll(k).length !== 1) || (params.has('runId') && params.has('sample')) || (params.has('sample') && params.get('sample') !== 'true')) throw new ReviewError(422, "Invalid query fields");
    if (params.get("sample") === "true") return Response.json({ input: sampleInput }, { headers });
    if (params.has("runId")) return Response.json(await savedReview(await own(user.id, params.get("runId")!), user.id, skill), { headers });
    const items = await (await serverOwnerRunHistory()).listOwn({ modelId: MODEL_ID, from: null, to: null, cursor: null, limit: 25 });
    const runs = [];
    for (const item of items.filter(r => r.userId === user.id && r.modelId === MODEL_ID).slice(0, 25)) {
      const detail = await own(user.id, item.id);
      // Derive listing from verified detail; never trust a separate mutable display summary.
      runs.push({ id: detail.id, createdAt: detail.createdAt, status: detail.status, resultDisplaySummary: detail.resultDisplaySummary });
    }
    return Response.json({ runs }, { headers });
  } catch (error) { return failure(error); }
}
async function POST(request: Request) {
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
      const run = await own(user.id, body.runId); const saved = await savedReview(run, user.id, skill);
      if (saved.output.status !== "succeeded") throw new ReviewError(409, "Blocked run has no export");
      // Event and artifact both refer to the same retained owner-scoped run.
      await recordTrialEvent(await serverTrialEventStore(), user.id, run.id, { kind: "export", format: body.format });
      const artifact = body.format === "json" ? JSON.stringify(saved, null, 2) : body.format === "csv" ? outputCSV(saved) : saved.output.html;
      return new Response(artifact, { headers: { ...headers, "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-type": body.format === "json" ? "application/json" : body.format === "csv" ? "text/csv; charset=utf-8" : "text/html; charset=utf-8", "content-disposition": `attachment; filename="portfolio-review-${run.id}.${body.format}"` } });
    }
    let normalized; let original;
    if (body.action === "replay") {
      await limit(user.id, "replay"); original = await own(user.id, body.runId);
      const saved = await savedReview(original, user.id, skill);
      normalized = { input: saved.input, mode: saved.trial.mode as "sample" | "upload" };
    } else {
      try { normalized = normalizeRequest(body); } catch (error) { if (error instanceof z.ZodError) throw error; throw new ReviewError(422, error instanceof Error ? error.message : "Invalid facts"); }
    }
    const run = await executeReview({ skill, userId: user.id, ...normalized, idempotencyKey: body.idempotencyKey, store: serverRunStore(), original });
    return Response.json(await savedReview(await own(user.id, run.id), user.id, skill), { status: 201, headers });
  } catch (error) { return failure(error); }
}

return { GET, POST };
}
