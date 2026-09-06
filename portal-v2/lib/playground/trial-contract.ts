import { z } from "zod";
import { VersionTupleSchema, SourceReferenceSchema } from "./types";
import { FINANCE_CAPABILITIES } from "./finance-registry";

const digest = z.string().regex(/^(sha256:)?[0-9a-f]{64}$/);
const text = z.string().min(1).max(256);
export const TrialModeSchema = z.enum(["sample", "upload", "live"]);
export const GeneratorProvenanceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("deterministic"), implementation: text, digest }),
  z.object({ kind: z.literal("llm"), provider: text, model: text, promptVersion: text, promptDigest: digest, originalArtifactId: text }),
]);
export const TrialEventInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("export"), format: z.enum(["json", "csv", "html"]) }).strict(),
  z.object({ kind: z.literal("feedback"), rating: z.enum(["helpful", "not-helpful"]), comment: z.string().max(2000).default("") }).strict(),
]);
export const TrialEventSchema = z.object({
  eventId: z.string().uuid(), runId: z.string().uuid(), actorId: z.string().uuid(),
  occurredAt: z.string().datetime(), payload: TrialEventInputSchema,
});
/** Metadata only; original inputs and artifacts stay in the permission-protected run store. */
export const TrialRunSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  skillId: z.enum(FINANCE_CAPABILITIES.map(c => c.skillId)),
  version: VersionTupleSchema,
  sourceProvenance: z.array(SourceReferenceSchema).min(1),
  adapter: z.object({ version: text, digest }),
  runId: z.string().uuid(), memberId: z.string().uuid(), idempotencyKey: text,
  startedAt: z.string().datetime(), completedAt: z.string().datetime(), durationMs: z.number().int().nonnegative(),
  mode: TrialModeSchema,
  data: z.object({
    mode: z.enum(["synthetic", "user-provided", "public-sources", "licensed-provider"]),
    asOf: z.string().date().nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
    unit: text.nullable(), periods: z.array(text), sources: z.array(SourceReferenceSchema), gaps: z.array(text),
  }),
  generator: GeneratorProvenanceSchema,
  inputDigest: digest,
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("succeeded"), artifactIds: z.array(text).min(1) }),
    z.object({ status: z.enum(["failed", "blocked", "cancelled"]), code: text, message: text }),
  ]),
  exports: z.array(TrialEventSchema), feedback: z.array(TrialEventSchema),
}).strict().superRefine((run, ctx) => {
  const duration = Date.parse(run.completedAt) - Date.parse(run.startedAt);
  if (duration < 0 || duration !== run.durationMs) ctx.addIssue({ code: "custom", message: "duration must match timestamps", path: ["durationMs"] });
  const modes = { sample: ["synthetic"], upload: ["user-provided"], live: ["public-sources", "licensed-provider"] };
  if (!modes[run.mode].includes(run.data.mode)) ctx.addIssue({ code: "custom", message: "trial/data mode mismatch", path: ["data", "mode"] });
  if (run.outcome.status === "succeeded" && (!run.data.sources.length || !run.data.asOf || (!run.data.currency && run.skillId !== "research.company-update") || !run.data.unit || (!run.data.periods.length && run.skillId !== "research.company-update"))) {
    ctx.addIssue({ code: "custom", message: "successful finance output requires dated, normalized facts", path: ["data"] });
  }
  for (const [field, kind] of [["exports", "export"], ["feedback", "feedback"]] as const) {
    for (const event of run[field]) {
      if (event.runId !== run.runId || event.actorId !== run.memberId || event.payload.kind !== kind || Date.parse(event.occurredAt) < Date.parse(run.completedAt)) ctx.addIssue({ code: "custom", message: "event must belong to this completed run and member", path: [field] });
    }
  }
  if (run.exports.length && run.outcome.status !== "succeeded") ctx.addIssue({ code: "custom", message: "cannot export an unsuccessful run", path: ["exports"] });
});
export type TrialRun = z.infer<typeof TrialRunSchema>;
export type TrialEvent = z.infer<typeof TrialEventSchema>;
export type TrialEventInput = z.infer<typeof TrialEventInputSchema>;
