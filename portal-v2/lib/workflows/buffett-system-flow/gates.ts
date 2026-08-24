/**
 * WP-2B：G2 / G3 gate 评估（纯函数，fail-closed）。
 */
import type { AuditCheck, GateResult } from "@/lib/playground/types";
import { BREAKER_ORDER, TERMINAL_SHARE_DEFAULT_LIMIT, type BuffettRunState } from "./definition";
import { evidenceCompletenessDefects, subjectDefects } from "./evidence";

function check(
  id: string,
  status: "pass" | "fail",
  message: string,
  blocking = true,
): AuditCheck {
  return {
    id,
    scope: "run",
    severity: blocking ? "error" : "info",
    status,
    message,
    blocking,
  };
}

/**
 * G2：subject 完备 + 证据完备（每条 claim/period/sourceId/entityScope 非空）。
 * epistemicStatus 由存储层原样保留，gate 不改写认知状态。
 */
export function evaluateG2(state: BuffettRunState): GateResult {
  const items: AuditCheck[] = [];

  const subjectIssues = subjectDefects(state.subject);
  items.push(
    check(
      "G2-SUBJECT-COMPLETE",
      subjectIssues.length === 0 ? "pass" : "fail",
      subjectIssues.length === 0
        ? "subject 完备"
        : subjectIssues.map((issue) => issue.message).join("; "),
    ),
  );

  const evidenceIssues = evidenceCompletenessDefects(state.evidence);
  items.push(
    check(
      "G2-EVIDENCE-COMPLETE",
      evidenceIssues.length === 0 ? "pass" : "fail",
      evidenceIssues.length === 0
        ? `全部 ${state.evidence.length} 条证据结构完备`
        : evidenceIssues.map((issue) => `${issue.code}(${issue.message})`).join("; "),
    ),
  );

  const failed = items.filter((item) => item.status === "fail" && item.blocking);
  return { gate: "G2", status: failed.length === 0 ? "pass" : "fail", items };
}

/**
 * G3：final succeeded 子运行已附着、无 blocking 的 engine/run 失败检查、
 * breaker 按 T4→T1→T2→T3→T5→T6→T7→T8 全部完成、limitations 已记录、
 * terminalShare（若提供）不超过 0.95。任一缺失即 fail（fail-closed）。
 */
export function evaluateG3(state: BuffettRunState): GateResult {
  const items: AuditCheck[] = [];

  const finalChildren = state.childRuns.filter(
    (child) => child.mode === "final" && state.selectedSkillIds.includes(child.skillId),
  );
  const succeededFinal = finalChildren.filter((child) => child.status === "succeeded");
  items.push(
    check(
      "G3-FINAL-CHILD-SUCCEEDED",
      succeededFinal.length > 0 ? "pass" : "fail",
      succeededFinal.length > 0
        ? `final succeeded 子运行：${succeededFinal.map((child) => child.childRunId).join(", ")}`
        : "缺少已附着且 succeeded 的 final 子运行",
    ),
  );

  const blockingChecks = succeededFinal.flatMap((child) =>
    child.checks.filter(
      (audit) =>
        audit.blocking &&
        audit.status === "fail" &&
        (audit.scope === "engine" || audit.scope === "run"),
    ),
  );
  items.push(
    check(
      "G3-NO-BLOCKING-FAILED-CHECKS",
      blockingChecks.length === 0 ? "pass" : "fail",
      blockingChecks.length === 0
        ? "无 blocking 的 engine/run 失败检查"
        : blockingChecks.map((audit) => `${audit.id}: ${audit.message}`).join("; "),
    ),
  );

  const recordedIds = state.breakers.map((breaker) => breaker.breakerId);
  const expectedPrefix = BREAKER_ORDER.slice(0, recordedIds.length).join(",");
  const orderOk =
    recordedIds.length === BREAKER_ORDER.length && recordedIds.join(",") === BREAKER_ORDER.join(",");
  items.push(
    check(
      "G3-BREAKERS-COMPLETE-AND-ORDERED",
      orderOk ? "pass" : "fail",
      orderOk
        ? "8 项 breaker 已按 T4→T1→T2→T3→T5→T6→T7→T8 完成"
        : recordedIds.join(",") !== expectedPrefix || recordedIds.length < BREAKER_ORDER.length
          ? `breaker 记录缺失或乱序：[${recordedIds.join(",")}]，期望 [${BREAKER_ORDER.join(",")}]`
          : "breaker 记录不完整",
    ),
  );

  // 任何 breaker status=fail 都使 G3 失败并阻止 ready（与顺序/完备性分开的独立 blocking 项）。
  const failedBreakers = state.breakers.filter((breaker) => breaker.status === "fail");
  items.push(
    check(
      "G3-BREAKERS-ALL-PASS",
      failedBreakers.length === 0 ? "pass" : "fail",
      failedBreakers.length === 0
        ? "全部 breaker status=pass"
        : `breaker fail：${failedBreakers.map((breaker) => breaker.breakerId).join(", ")}`,
    ),
  );

  items.push(
    check(
      "G3-LIMITATIONS-RECORDED",
      state.limitations.length > 0 ? "pass" : "fail",
      state.limitations.length > 0
        ? `${state.limitations.length} 条 limitation 已记录`
        : "缺少记录的 limitations",
    ),
  );

  const terminalShares = succeededFinal
    .map((child) => child.terminalShare)
    .filter((value): value is number => typeof value === "number");
  const overLimit = terminalShares.filter(
    (value) => value > TERMINAL_SHARE_DEFAULT_LIMIT,
  );
  items.push(
    check(
      "G3-TERMINAL-SHARE",
      overLimit.length === 0 ? "pass" : "fail",
      overLimit.length === 0
        ? terminalShares.length === 0
          ? "未提供 terminalShare（默认通过）"
          : `terminalShare 最大 ${Math.max(...terminalShares)} ≤ ${TERMINAL_SHARE_DEFAULT_LIMIT}`
        : `terminalShare ${overLimit.join(", ")} > ${TERMINAL_SHARE_DEFAULT_LIMIT}`,
    ),
  );

  const failed = items.filter((item) => item.status === "fail" && item.blocking);
  return { gate: "G3", status: failed.length === 0 ? "pass" : "fail", items };
}

/** 状态上的 blockers 视图：G2/G3 当前失败项。 */
export function blockersFromGates(state: BuffettRunState): Array<{ code: string; message: string }> {
  return state.gates
    .flatMap((gate) => gate.items)
    .filter((item) => item.status === "fail" && item.blocking)
    .map((item) => ({ code: item.id, message: item.message }));
}
