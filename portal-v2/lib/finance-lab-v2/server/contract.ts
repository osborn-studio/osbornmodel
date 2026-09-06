import { z } from "zod";
import { dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring } from "../calculations";

export const VERSION = "2.0.0";
// Build-time digest of sorted [{path,sha256}] for the five calculation TypeScript files.
export const KERNEL_DIGEST = "sha256:be4da61abc01f77b362c0b55d4ff34b1cdc1e3d374359e083e96ea4a26e72d80";
export const calculationDescriptors = {
  "equity.dcf-workbook": dcfWorkbook,
  "finance.sensitivity-analysis": sensitivityAnalysis,
  "equity.candlestick-analysis": candlestickAnalysis,
  "finance.macro-tracker": macroTracker,
  "equity.stock-monitoring": stockMonitoring,
} as const;
export const skillIdSchema = z.enum(["equity.dcf-workbook", "finance.sensitivity-analysis", "equity.candlestick-analysis", "finance.macro-tracker", "equity.stock-monitoring"]);
export type CalculationSkillId = z.infer<typeof skillIdSchema>;
export const MODEL_IDS: Record<CalculationSkillId, string> = {
  "equity.dcf-workbook": "finance-lab-v2-dcf",
  "finance.sensitivity-analysis": "finance-lab-v2-sensitivity",
  "equity.candlestick-analysis": "finance-lab-v2-candlestick",
  "finance.macro-tracker": "finance-lab-v2-macro-tracker",
  "equity.stock-monitoring": "finance-lab-v2-stock-monitoring",
};
export const sampleIdFor = (skillId: CalculationSkillId) => `${skillId}@${VERSION}:synthetic-1`;
export const modeSchema = z.enum(["sample", "sample_derived", "user"]);
export type CalculationMode = z.infer<typeof modeSchema>;
export const keySchema = z.string().regex(/^[A-Za-z0-9._:\-]{8,128}$/);
export const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sample"), idempotencyKey: keySchema }).strict(),
  z.object({ action: z.literal("run"), input: z.unknown(), mode: modeSchema, derivedFromSampleId: z.string().max(160).nullable().optional(), idempotencyKey: keySchema }).strict(),
  z.object({ action: z.literal("replay"), runId: z.string().uuid(), idempotencyKey: keySchema }).strict(),
  z.object({ action: z.literal("export"), runId: z.string().uuid(), format: z.enum(["json", "html"]) }).strict(),
  z.object({ action: z.literal("feedback"), runId: z.string().uuid(), rating: z.enum(["helpful", "not-helpful"]), comment: z.string().max(2000).default("") }).strict(),
]);
export type CalculationRequest = z.infer<typeof requestSchema>;
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const metadataSchema = z.object({
  schemaVersion: z.literal("finance-lab-calculation/2.0.0"),
  skillId: skillIdSchema, modelId: z.string().max(100), memberId: z.string().uuid(),
  version: z.literal(VERSION), kernelDigest: z.literal(KERNEL_DIGEST),
  mode: modeSchema, derivedFromSampleId: z.string().max(160).nullable(), sampleId: z.string().max(160), sampleHash: digest,
  inputHash: digest, outputHash: digest, replayOfRunId: z.string().uuid().nullable(),
  verificationStatus: z.literal("candidate"), runtime: z.literal("vercel-nodejs"),
}).strict();
export type CalculationMetadata = z.infer<typeof metadataSchema>;
export class CalculationError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const MAX_REQUEST_BYTES = 1024 * 1024;
