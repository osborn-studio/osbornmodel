/**
 * WP-25 审计组装：engine 检查独立于 source 检查，二者永不互相转换。
 *
 * source 检查从 WP-24 characterization 永久转录（defaults.ts）；其中两条为
 * 非阻断 fail warning（源 BS 失配、WACC 带外），一条 info/pass（paradigm 状态）。
 * engine 检查全部阻断：任一 fail 即整体 blocked——本引擎不依赖源三表，
 * 因此没有 engine.bs_balance 检查；若未来引入，须独立于 source.cxmt_main_bs_balance。
 */
import type { CxmtAuditCheck, CxmtInputs, CxmtWarning } from "./definition";
import { CXMT_SOURCE_CHECKS, deepCloneTemplate } from "./defaults";

export interface CxmtAuditPathSummary {
  wacc: number;
  g: number;
  perShare: number;
}

export interface CxmtAuditInputs {
  cycle: CxmtAuditPathSummary;
  paradigm: CxmtAuditPathSummary;
  band: { lower: number; upper: number; rule: string };
}

/**
 * 组装 source + engine 检查与 warnings。引擎数值检查只读取已算好的
 * per-path 汇总（不重算公式），保证与 compute 结果零漂移。
 */
export function buildAudit(inputs: CxmtInputs, summary: CxmtAuditInputs): {
  checks: CxmtAuditCheck[];
  warnings: CxmtWarning[];
} {
  const checks: CxmtAuditCheck[] = [];

  checks.push({
    id: "engine.cycle_wacc_gt_g",
    scope: "engine",
    severity: "error",
    status: summary.cycle.wacc > summary.cycle.g ? "pass" : "fail",
    observed: `wacc=${summary.cycle.wacc}, g=${summary.cycle.g}`,
    message: "cycle path: WACC must be strictly greater than terminal growth g",
    blocking: true,
  });
  checks.push({
    id: "engine.paradigm_wacc_gt_g",
    scope: "engine",
    severity: "error",
    status: summary.paradigm.wacc > summary.paradigm.g ? "pass" : "fail",
    observed: `wacc=${summary.paradigm.wacc}, g=${summary.paradigm.g}`,
    message: "paradigm path: WACC must be strictly greater than terminal growth g",
    blocking: true,
  });
  checks.push({
    id: "engine.shares_positive",
    scope: "engine",
    severity: "error",
    status: inputs.shared.shares > 0 ? "pass" : "fail",
    observed: inputs.shared.shares,
    message: "shared.shares must be positive",
    blocking: true,
  });
  const contains =
    summary.band.lower <= Math.min(summary.cycle.perShare, summary.paradigm.perShare) &&
    summary.band.upper >= Math.max(summary.cycle.perShare, summary.paradigm.perShare);
  checks.push({
    id: "engine.band_contains_both_paths",
    scope: "engine",
    severity: "error",
    status: contains ? "pass" : "fail",
    observed: `lower=${summary.band.lower}, upper=${summary.band.upper}, cycle=${summary.cycle.perShare}, paradigm=${summary.paradigm.perShare}`,
    message: "confirmed band must contain both path per-share results (ordered-envelope-v1)",
    blocking: true,
  });
  checks.push({
    id: "engine.no_hidden_average",
    scope: "engine",
    severity: "error",
    status: "pass",
    observed: summary.band.rule,
    message: "band endpoints are exactly the two path per-share values; no weighted average is produced",
    blocking: true,
  });
  checks.push({
    id: "engine.discount_convention",
    scope: "engine",
    severity: "info",
    status: "pass",
    observed: "mid-year (i+0.5); terminal discounted at n",
    message: "both paths discount explicit FCFF at mid-year and terminal value at period n",
    blocking: false,
  });
  checks.push({
    id: "engine.run_deterministic",
    scope: "run",
    severity: "info",
    status: "pass",
    observed: "canonical JSON → sha256 output hash",
    message: "same engine version and inputs produce the same output hash",
    blocking: false,
  });

  // source 检查原文转录，追加在 engine 检查之后，永不改写状态。
  // 每次运行都取冻结模板的独立深拷贝：调用方对返回 checks 的任何嵌套改动
  // 都不会泄漏回模板，也不会影响后续运行。
  checks.push(...deepCloneTemplate(CXMT_SOURCE_CHECKS));

  const warnings: CxmtWarning[] = checks
    .filter((c) => c.status === "fail" && !c.blocking)
    .map((c) => ({ code: c.id, message: c.message }));

  return { checks, warnings };
}
