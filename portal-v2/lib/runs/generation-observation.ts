import { z } from "zod";

/** Proxy observations are not durable finance runs or page-view success events. */
export const GenerationObservationSchema = z.object({
  event: z.literal("generation.completed"),
  runId: z.string().uuid(),
  skillId: z.enum(["equity.generic-dcf", "deck.project-pitch", "ecommerce.review-analyzer"]),
  startedAt: z.string().datetime(), completedAt: z.string().datetime(),
  durationMs: z.number().int().nonnegative(),
  outcome: z.enum(["succeeded", "failed"]), httpStatus: z.number().int().min(100).max(599),
});
export type GenerationObservation = z.infer<typeof GenerationObservationSchema>;
export async function observeGeneration(
  skillId: GenerationObservation["skillId"],
  execute: () => Promise<Response>,
  emit: (event: GenerationObservation) => void = event => console.info(JSON.stringify(event)),
): Promise<Response> {
  const runId = crypto.randomUUID();
  const start = Date.now();
  let response: Response;
  try { response = await execute(); } catch {
    response = Response.json({ code: "GENERATION_FAILED", error: "生成失败，请稍后重试" }, { status: 502 });
  }
  const end = Math.max(start, Date.now());
  const observation = GenerationObservationSchema.parse({
    event: "generation.completed", runId, skillId,
    startedAt: new Date(start).toISOString(), completedAt: new Date(end).toISOString(),
    durationMs: end - start, outcome: response.ok ? "succeeded" : "failed", httpStatus: response.status,
  });
  // Metadata only: never log request/response bodies, identities, prompts or credentials.
  emit(observation);
  const headers = new Headers(response.headers);
  headers.set("x-osborn-run-id", runId);
  headers.set("x-osborn-duration-ms", String(observation.durationMs));
  headers.set("x-osborn-outcome", observation.outcome);
  headers.set("cache-control", "private, no-store");
  return new Response(response.body, { status: response.status, headers });
}
