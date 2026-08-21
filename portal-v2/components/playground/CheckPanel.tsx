/**
 * WP-13：共享校验面板（规格 §5.5 AuditCheck 分层展示，ADR-VS-004）。
 *
 * source / engine / run 三层 checks 必须全部可见：隐藏失败校验、
 * 隐藏 source warning 都被规格 §12.3 禁止。状态以文本 + 颜色双通道表达。
 */
import {
  CHECK_SCOPE_LABELS,
  CHECK_STATUS_TEXT,
  checkStatusColor,
  formatObservedValue,
  type AuditCheck,
  type Warning,
} from "./shared";

const SCOPE_ORDER: AuditCheck["scope"][] = ["source", "engine", "run"];

function CheckRow({ check }: { check: AuditCheck }) {
  const blockingText = check.blocking ? "阻断项" : "非阻断";
  return (
    <tr>
      <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>
        <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ border: `1px solid ${checkStatusColor(check.status)}`, color: checkStatusColor(check.status) }}>
          {CHECK_STATUS_TEXT[check.status]}
        </span>
      </td>
      <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{check.id}</td>
      <td className="py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{check.message}</td>
      <td className="num py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>
        {formatObservedValue(check.observed)}
      </td>
      <td className="num py-2 pr-3 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>
        {formatObservedValue(check.expected)}
        {check.tolerance !== undefined ? ` ±${check.tolerance}` : ""}
      </td>
      <td className="py-2 align-top" style={{ borderBottom: "1px solid var(--border-soft)" }}>{blockingText}</td>
    </tr>
  );
}

export function CheckPanel({ checks, warnings = [] }: { checks: AuditCheck[]; warnings?: Warning[] }) {
  return (
    <section aria-label="校验与警告" className="flex flex-col gap-4">
      <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="校验表">
        <table className="w-full min-w-[720px] border-collapse text-[11px]">
          <caption className="sr-only">审计校验：状态、编号、说明、观测值、期望值与阻断标记</caption>
          <thead>
            <tr>
              {["状态", "校验", "说明", "观测值", "期望值", "阻断"].map((header) => (
                <th key={header} scope="col" className="py-2 text-left" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SCOPE_ORDER.flatMap((scope) =>
              checks
                .filter((check) => check.scope === scope)
                .map((check) => <CheckRow key={`${scope}:${check.id}`} check={check} />),
            )}
          </tbody>
        </table>
      </div>
      <p className="text-[11px]" style={{ color: "var(--soft)" }}>
        {SCOPE_ORDER.filter((scope) => checks.some((check) => check.scope === scope))
          .map((scope) => CHECK_SCOPE_LABELS[scope])
          .join(" · ")}
      </p>
      {warnings.length > 0 ? (
        <div role="status" className="rounded-xl p-4" style={{ color: "#6f560f", background: "#fff8e9", border: "1px solid #f0e3bd" }}>
          <h3 className="mb-2 text-sm font-semibold">警告</h3>
          <ul className="space-y-1.5 pl-4 text-[12px] leading-5">
            {warnings.map((warning) => (
              <li key={`${warning.code}:${warning.message}`} className="list-disc">
                <b>{warning.code}</b> · {warning.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
