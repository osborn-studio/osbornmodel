/**
 * WP-2B：证据存储与完备性检查。
 *
 * 证据是惰性存储值：任何字符串（包括 prompt-injection 文本）都只被原样保存，
 * 永远不会影响动作、skill、gate 或 breaker 的选择。唯一被检查的是结构完备性。
 */
import type { EvidenceRecord } from "@/lib/playground/types";
import type { SubjectIdentity } from "./definition";

/** 单条证据的 G2 完备性缺失项（code 与 message，供 AuditCheck 生成）。 */
export function evidenceDefects(record: EvidenceRecord): Array<{ code: string; message: string }> {
  const defects: Array<{ code: string; message: string }> = [];
  if (typeof record.claim !== "string" || record.claim.trim() === "") {
    defects.push({ code: "EVIDENCE_CLAIM_MISSING", message: `evidence ${record.id ?? "?"}: claim 为空` });
  }
  if (typeof record.period !== "string" || record.period.trim() === "") {
    defects.push({ code: "EVIDENCE_PERIOD_MISSING", message: `evidence ${record.id ?? "?"}: period 缺失` });
  }
  if (typeof record.sourceId !== "string" || record.sourceId.trim() === "") {
    defects.push({ code: "EVIDENCE_SOURCE_MISSING", message: `evidence ${record.id ?? "?"}: sourceId 缺失` });
  }
  if (typeof record.entityScope !== "string" || record.entityScope.trim() === "") {
    defects.push({ code: "EVIDENCE_ENTITY_SCOPE_MISSING", message: `evidence ${record.id ?? "?"}: entityScope 为空` });
  }
  return defects;
}

/** G2 证据完备：至少一条证据，且每条 claim/period/sourceId/entityScope 均非空。 */
export function evidenceCompletenessDefects(
  evidence: readonly EvidenceRecord[],
): Array<{ code: string; message: string }> {
  const defects: Array<{ code: string; message: string }> = [];
  if (evidence.length === 0) {
    defects.push({ code: "EVIDENCE_EMPTY", message: "证据集为空" });
    return defects;
  }
  for (const record of evidence) {
    defects.push(...evidenceDefects(record));
  }
  return defects;
}

/**
 * 惰性存储：仅做结构拷贝，原样保留全部字段（含 epistemicStatus 与任意注入文本）。
 * 拷贝件由 reducer 深冻结；不解释任何内容。
 */
export function storeEvidence(evidence: readonly EvidenceRecord[]): EvidenceRecord[] {
  return evidence.map((record) => ({ ...record }));
}

/** subject 完备性缺陷（与 definition.isSubjectComplete 同一判定，供 gate 使用）。 */
export function subjectDefects(subject: SubjectIdentity | null): Array<{ code: string; message: string }> {
  if (!subject) return [{ code: "SUBJECT_MISSING", message: "subject 缺失" }];
  if (typeof subject.name !== "string" || subject.name.trim() === "") {
    return [{ code: "SUBJECT_NAME_MISSING", message: "subject.name 为空" }];
  }
  if (subject.entityId !== undefined && subject.entityId.trim() === "") {
    return [{ code: "SUBJECT_ENTITY_ID_EMPTY", message: "subject.entityId 为空字符串" }];
  }
  return [];
}
