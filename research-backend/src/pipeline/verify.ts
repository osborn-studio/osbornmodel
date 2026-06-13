import type { LlmProvider } from "../providers/types";
import type { Entity } from "./entity";
import type { SectionDraft } from "./research";
import { parseJsonLoose } from "./json";

export type VerifyStatus = "verified" | "low-confidence" | "conflicting" | "missing";

export interface VerifyResult {
  status: VerifyStatus;
  notes: string;
}

const SYSTEM = "你是一名独立尽调复核员，任务是挑错：核对章节中的关键事实是否可靠。只输出 JSON。";

export function normalizeVerify(raw: unknown): VerifyResult {
  const ok = ["verified", "low-confidence", "conflicting"];
  if (raw && typeof raw === "object" && ok.includes((raw as { status?: string }).status ?? "")) {
    const r = raw as { status: VerifyStatus; notes?: unknown };
    return { status: r.status, notes: String(r.notes ?? "") };
  }
  return { status: "low-confidence", notes: "复核输出无法解析，按低置信处理" };
}

export async function verifySection(draft: SectionDraft, entity: Entity, verifier: LlmProvider): Promise<VerifyResult> {
  const raw = await verifier.generate({
    system: SYSTEM,
    prompt: `公司：${entity.canonicalName}\n章节《${draft.title}》草稿：\n${draft.draftMd}\n\n请复核该章节关键事实的可靠性，输出严格 JSON：\n{"status": "verified" 或 "low-confidence" 或 "conflicting", "notes": "一两句复核说明，指出低置信或互相矛盾之处"}`,
    maxTokens: 800,
  });
  return normalizeVerify(parseJsonLoose(raw));
}
