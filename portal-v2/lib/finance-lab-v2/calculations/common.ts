import { z } from "zod";

export const boundedNumber = z.number().finite().min(-1e15).max(1e15);
export const positiveNumber = z.number().finite().min(1e-9).max(1e15);
export const text = z.string().trim().min(1).max(240);
export const sourceId = z.string().regex(/^[A-Za-z0-9._-]{1,80}$/);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const parsed = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
}, "Invalid calendar date");
export const timestamp = z.string().datetime({ offset: true });
export const contextShape = {
  inputMode: z.enum(["synthetic", "user_provided"]),
  asOf: timestamp,
  sources: z.array(z.object({ id: sourceId, label: text, locator: text }).strict()).min(1).max(100),
};
export type Context = z.infer<z.ZodObject<typeof contextShape>>;
const scalar = z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()]);
export const calculationOutputSchema = z.object({
  skillId: text,
  version: z.literal("2.0.0"),
  status: z.literal("candidate"),
  summary: z.record(z.string(), scalar),
  tables: z.array(z.object({ id: text, rows: z.array(z.record(z.string(), scalar)).max(10000) }).strict()).max(10),
  checks: z.array(z.object({ code: text, passed: z.boolean(), detail: text }).strict()).max(30),
  warnings: z.array(z.string().max(2000)).max(100),
  provenance: z.object(contextShape).strict(),
}).strict();
export type CalculationOutput = z.infer<typeof calculationOutputSchema>;
export type Row = CalculationOutput["tables"][number]["rows"][number];

export const syntheticContext: Context = {
  inputMode: "synthetic", asOf: "2026-09-01T00:00:00Z",
  sources: [{ id: "synthetic", label: "Invented arithmetic fixture, not market data", locator: "finance-lab-v2 synthetic fixture" }],
};

export function validateSources(context: Context, refs: string[]): void {
  const ids = new Set(context.sources.map(s => s.id));
  if (ids.size !== context.sources.length) throw new Error("duplicate_source_id: source IDs must be unique");
  for (const ref of refs) if (!ids.has(ref)) throw new Error(`unknown_source_id: ${ref}`);
}

export function output(skillId: string, context: Context, summary: CalculationOutput["summary"], tables: CalculationOutput["tables"], warnings: string[], checks: CalculationOutput["checks"] = []): CalculationOutput {
  return calculationOutputSchema.parse({
    skillId, version: "2.0.0", status: "candidate", summary, tables,
    checks: [{ code: "finite_output", passed: true, detail: "Enforced by output schema: all numeric summary/table values are finite; unavailable values are null. Not independent financial verification." }, ...checks],
    warnings: ["Supplied-input candidate only; no live retrieval, investment advice or production-release claim.", ...(context.inputMode === "synthetic" ? ["Synthetic invented data; not actual financial observations."] : []), ...warnings],
    provenance: { inputMode: context.inputMode, asOf: context.asOf, sources: context.sources },
  });
}

export function ensureAtCutoff(at: string, asOf: string): void {
  if (Date.parse(at) > Date.parse(asOf)) throw new Error("after_cutoff: input timestamp exceeds asOf");
}
