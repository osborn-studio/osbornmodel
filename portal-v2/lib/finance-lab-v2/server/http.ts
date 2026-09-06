import "server-only";
import { z } from "zod";
import { AccessError } from "@/lib/auth-server";
import type { RunStore } from "@/lib/runs/service";
import type { RunDetail, RunListItem } from "@/lib/runs/history";
import { decodeRunCursor, encodeRunCursor, type RunHistoryQuery } from "@/lib/runs/history-store";
import { TrialEventSchema, type TrialEvent } from "@/lib/playground/trial-contract";
import { CalculationError, calculationDescriptors, MAX_REQUEST_BYTES, MODEL_IDS, requestSchema, sampleIdFor, skillIdSchema, type CalculationSkillId } from "./contract";
import { executeCalculation, normalizeCalculation, savedCalculation } from "./runtime";
import { exportCalculation } from "./export";

export interface CalculationDependencies {
  authorize(skillId: CalculationSkillId): Promise<{ id: string }>;
  enabled(): boolean;
  consumeRate(userId: string, action: "submit" | "replay" | "list" | "detail"): Promise<boolean>;
  history(): Promise<{ getOwn(userId: string, runId: string): Promise<RunDetail | null>; listOwn(query: RunHistoryQuery): Promise<RunListItem[]> }>;
  store(): RunStore;
  events(): Promise<{ append(event: TrialEvent): Promise<void> }>;
}
const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
function failure(error: unknown) {
  const known = error instanceof CalculationError || error instanceof AccessError;
  return Response.json({ error: {
    code: error instanceof CalculationError ? error.code : error instanceof AccessError ? error.status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN" : error instanceof z.ZodError ? "INVALID_SCHEMA" : "SERVICE_UNAVAILABLE",
    message: known ? error.message : error instanceof z.ZodError ? "Invalid request fields." : "Calculation service unavailable.",
    ...(error instanceof z.ZodError ? { details: error.issues.slice(0, 30).map(issue => ({ path: issue.path.join("."), message: issue.message })) } : {}),
  } }, { status: known ? error.status : error instanceof z.ZodError ? 422 : 503, headers });
}
async function boundedJSON(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) throw new CalculationError(413, "REQUEST_TOO_LARGE", "Request exceeds 1 MiB.");
  const reader = request.body?.getReader(); if (!reader) throw new CalculationError(400, "BODY_REQUIRED", "Missing request body.");
  const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    total += value.length;
    if (total > MAX_REQUEST_BYTES) { await reader.cancel(); throw new CalculationError(413, "REQUEST_TOO_LARGE", "Request exceeds 1 MiB."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new CalculationError(400, "INVALID_JSON", "Request must contain valid UTF-8 JSON."); }
}
function query(request: Request, post = false) {
  const params = new URL(request.url).searchParams;
  const allowed = post ? ["skillId"] : ["skillId", "runId", "sample", "limit", "cursor"];
  if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1)) throw new CalculationError(422, "INVALID_QUERY", "Unknown or repeated query fields.");
  const skillId = skillIdSchema.parse(params.get("skillId"));
  if ((params.has("sample") && params.get("sample") !== "true") || (params.has("sample") && params.has("runId")) || ((params.has("sample") || params.has("runId")) && (params.has("cursor") || params.has("limit")))) throw new CalculationError(422, "INVALID_QUERY", "Sample, saved-run and list queries cannot be combined.");
  const limit = params.has("limit") ? z.string().regex(/^[1-9]\d?$/).transform(Number).pipe(z.number().max(25)).parse(params.get("limit")) : 25;
  const cursor = params.has("cursor") && params.get("cursor")!.length <= 512 ? decodeRunCursor(params.get("cursor")!) : null;
  if (params.has("cursor") && !cursor) throw new CalculationError(422, "INVALID_CURSOR", "Invalid pagination cursor.");
  return { skillId, params, limit, cursor };
}
/** Production dependencies require an enabled Vercel runtime; tests inject ports, never environment bypasses. */
export function createCalculationHandlers(deps: CalculationDependencies) {
  async function authorize(skillId: CalculationSkillId) {
    const user = await deps.authorize(skillId);
    if (!deps.enabled()) throw new CalculationError(503, "CAPABILITY_DISABLED", "Calculation candidates are disabled for this runtime.");
    return user;
  }
  async function limit(userId: string, action: "submit" | "replay" | "list" | "detail") {
    if (!await deps.consumeRate(userId, action)) throw new CalculationError(429, "RATE_LIMITED", "Too many requests.");
  }
  async function own(owner: string, skillId: CalculationSkillId, runId: string) {
    if (!z.string().uuid().safeParse(runId).success) throw new CalculationError(404, "RUN_NOT_FOUND", "Run not found");
    const run = await (await deps.history()).getOwn(owner, runId);
    if (!run || run.id !== runId) throw new CalculationError(404, "RUN_NOT_FOUND", "Run not found");
    return { run, saved: await savedCalculation(run, owner, skillId) };
  }
  return {
    async GET(request: Request) {
      try {
        const { skillId, params, limit: pageSize, cursor } = query(request);
        const user = await authorize(skillId); await limit(user.id, params.has("runId") ? "detail" : "list");
        if (params.has("sample")) return Response.json({ input: calculationDescriptors[skillId].sample, sampleId: sampleIdFor(skillId), version: "2.0.0", status: "candidate" }, { headers });
        if (params.has("runId")) return Response.json((await own(user.id, skillId, params.get("runId")!)).saved, { headers });
        const candidates = await (await deps.history()).listOwn({ modelId: MODEL_IDS[skillId], from: null, to: null, cursor, limit: pageSize });
        const items = candidates.filter(item => item.userId === user.id && item.modelId === MODEL_IDS[skillId]);
        const runs = [];
        for (const item of items.slice(0, pageSize)) {
          const { saved } = await own(user.id, skillId, item.id);
          runs.push({ id: item.id, createdAt: item.createdAt, modelId: item.modelId, skillId, meta: saved.meta, resultDisplaySummary: item.resultDisplaySummary, replayResult: saved.replayResult });
        }
        return Response.json({ runs, nextCursor: items.length > pageSize && runs.length ? encodeRunCursor(runs.at(-1)!) : null }, { headers });
      } catch (error) { return failure(error); }
    },
    async POST(request: Request) {
      try {
        const { skillId } = query(request, true); const user = await authorize(skillId);
        const origin = request.headers.get("origin");
        if (origin && origin !== new URL(request.url).origin) throw new CalculationError(403, "ORIGIN_MISMATCH", "Cross-origin mutation refused.");
        await limit(user.id, "submit");
        const body = requestSchema.parse(await boundedJSON(request));
        if (body.action === "feedback" || body.action === "export") {
          const { saved } = await own(user.id, skillId, body.runId);
          const payload = body.action === "feedback" ? { kind: "feedback", rating: body.rating, comment: body.comment } : { kind: "export", format: body.format };
          const event = TrialEventSchema.parse({ eventId: crypto.randomUUID(), runId: saved.runId, actorId: user.id, occurredAt: new Date().toISOString(), payload });
          // Reuse the existing append-only table, after v2 owner/skill/integrity validation.
          // Do not run the first-ten HTML export dispatcher on this namespaced result.
          await (await deps.events()).append(event);
          if (body.action === "feedback") return Response.json({ runId: saved.runId, eventId: event.eventId }, { headers });
          return new Response(exportCalculation(saved, body.format), { headers: { ...headers, "content-type": body.format === "json" ? "application/json; charset=utf-8" : "text/html; charset=utf-8", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-disposition": `attachment; filename="finance-calculation-${saved.runId}.${body.format}"` } });
        }
        let normalized; let original: RunDetail | undefined;
        if (body.action === "replay") {
          await limit(user.id, "replay"); const existing = await own(user.id, skillId, body.runId);
          original = existing.run; normalized = { input: existing.saved.input, mode: existing.saved.meta.mode, derivedFromSampleId: existing.saved.meta.derivedFromSampleId };
        } else normalized = await normalizeCalculation(skillId, body);
        const stored = await executeCalculation({ userId: user.id, skillId, ...normalized, original, idempotencyKey: body.idempotencyKey, store: deps.store() });
        return Response.json((await own(user.id, skillId, stored.id)).saved, { status: 201, headers });
      } catch (error) { return failure(error); }
    },
  };
}
