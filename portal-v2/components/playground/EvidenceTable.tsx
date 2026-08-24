/**
 * WP-13：共享证据表（规格 §5.6 EvidenceRecord 的展示层）。
 *
 * 只渲染调用方给定的证据记录；epistemicStatus 用文本标签表达，
 * 不允许 UI 改写 fact/assumption/inference 标记（ADR-VS-004）。
 */
import { CONFIDENCE_TEXT, EPISTEMIC_STATUS_TEXT, type EvidenceRecord } from "./shared";

export function EvidenceTable({ evidence, emptyText = "暂无证据记录。" }: {
  evidence: EvidenceRecord[];
  emptyText?: string;
}) {
  if (evidence.length === 0) {
    return <p className="text-[12px]" style={{ color: "var(--muted)" }}>{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="证据表">
      <table className="w-full min-w-[720px] border-collapse text-[11px]">
        <caption className="sr-only">证据记录：主张、取值、认识状态、来源与置信度</caption>
        <thead>
          <tr>
            {["主张", "取值", "期间", "认识状态", "来源", "置信度"].map((header) => (
              <th key={header} scope="col" className="py-2 text-left" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {evidence.map((record) => (
            <tr key={record.id}>
              <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{record.claim}</td>
              <td className="num py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>
                {record.value === undefined ? "—" : `${record.value}${record.unit ? ` ${record.unit}` : ""}`}
              </td>
              <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{record.period ?? "—"}</td>
              <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ border: "1px solid var(--border)", color: "var(--ink)" }}>
                  {EPISTEMIC_STATUS_TEXT[record.epistemicStatus]}
                </span>
              </td>
              <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{record.sourceId}</td>
              <td className="py-2 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{CONFIDENCE_TEXT[record.confidence]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
