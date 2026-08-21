/**
 * WP-2B：Buffett 流程纯 reducer —— 创建、转移、幂等与乐观并发。
 *
 * 纯度契约：不调用 Date.now / Math.random / 网络 / 全局可变状态；
 * 相同 (state, action) 恒等产出相同结果；输入与产出均深冻结（copy-on-write）。
 *
 * 幂等实现：state.idempotency 只存 {key, canonicalPayload, revision} 账本；
 * state.snapshotCores 按序追加 {revision, core}（core 为该次结果状态的克隆，
 * 其 snapshotCores 置空以防递归）。同键同载荷重放时用账目 revision 对应的
 * core + 截至该 revision 的 snapshotCores 重建精确的先前结果状态。
 */
import type { BuffettAction, BuffettRunState, CreateBuffettRunInput } from "./definition";
import {
  BUFFETT_INPUT_SCHEMA_VERSION,
  BUFFETT_WORKFLOW_VERSION,
  BREAKER_ORDER,
  BuffettFlowError,
  LEGAL_DOWNSTREAM_SKILL_IDS,
  canonicalJson,
  deepFreeze,
  isIsoTimestamp,
  isSubjectComplete,
  type BreakerRecord,
  type ChildRunRecord,
  type IdempotencyEntry,
  type OverrideRecord,
  type TransitionAuditRecord,
} from "./definition";
import { storeEvidence } from "./evidence";
import { blockersFromGates, evaluateG2, evaluateG3 } from "./gates";

export interface ApplyOptions {
  /** 乐观并发：必须等于当前 revision，否则抛 WORKFLOW_REVISION_CONFLICT 且零变更。 */
  expectedRevision: number;
  /** 同键同载荷 → 精确返回先前结果状态/revision（不新增 transition）。 */
  idempotencyKey?: string;
}

const CREATE_KEY_PREFIX = "create:";
const TRANSITION_KEY_PREFIX = "t:";

// ─── 确定性 skill 推荐 ───────────────────────────────────────────────────────

/**
 * 唯一由 subject 身份决定：CXMT/长鑫 → cxmt-double-band；BLTH/百利天恒 → blth-dcf；
 * 其余 → valuation-model-core。不读取任何证据字符串（证据是惰性数据）。
 */
export function recommendSkillIds(subjectName: string): string[] {
  const name = subjectName.toLowerCase();
  if (name.includes("cxmt") || subjectName.includes("长鑫")) {
    return ["equity.cxmt-double-band"];
  }
  if (name.includes("blth") || subjectName.includes("百利天恒")) {
    return ["equity.blth-dcf"];
  }
  return ["equity.valuation-model-core"];
}

// ─── 克隆工具 ────────────────────────────────────────────────────────────────

/** copy-on-write 全量克隆（不含幂等账本重建语义；调用方负责 snapshotCores）。 */
function cloneState(state: BuffettRunState): BuffettRunState {
  return {
    ...state,
    version: { ...state.version },
    subject: state.subject ? { ...state.subject } : null,
    gates: state.gates.map((gate) => ({ ...gate, items: gate.items.map((item) => ({ ...item })) })),
    evidence: state.evidence.map((record) => ({ ...record })),
    recommendedSkillIds: [...state.recommendedSkillIds],
    selectedSkillIds: [...state.selectedSkillIds],
    childRuns: state.childRuns.map((child) => ({
      ...child,
      checks: child.checks.map((audit) => ({ ...audit })),
      ...(child.terminalShare !== undefined ? { terminalShare: child.terminalShare } : {}),
    })),
    childRunIds: [...state.childRunIds],
    breakers: state.breakers.map((breaker) => ({ ...breaker })),
    limitations: [...state.limitations],
    overrides: state.overrides.map((override) => ({
      ...override,
      remainingRisks: [...override.remainingRisks],
    })),
    blockers: state.blockers.map((blocker) => ({ ...blocker })),
    transitions: state.transitions.map((record) => ({ ...record })),
    idempotency: state.idempotency.map((entry) => ({ ...entry })),
    snapshotCores: state.snapshotCores.map((core) => ({ ...core, core: cloneSnapshotCore(core.core) })),
  };
}

/** snapshot core 递归克隆（core 内 snapshotCores 恒为空，故无递归）。 */
function cloneSnapshotCore(core: BuffettRunState): BuffettRunState {
  const clone = cloneState(core);
  return { ...clone, snapshotCores: [] };
}

/** 生成结果状态的 snapshot core：克隆内容并把 snapshotCores 置空。 */
function makeSnapshotCore(state: BuffettRunState): { revision: number; core: BuffettRunState } {
  const clone = cloneState(state);
  return deepFreeze({ revision: state.revision, core: deepFreeze({ ...clone, snapshotCores: [] }) });
}

/** 幂等重放：core + 该 revision 的账目 + 截至该 revision 的 snapshotCores → 精确先前结果。 */
function rebuildFromSnapshot(state: BuffettRunState, revision: number): BuffettRunState {
  const index = state.snapshotCores.findIndex((snapshot) => snapshot.revision === revision);
  if (index === -1) {
    throw new BuffettFlowError("IDEMPOTENCY_KEY_CONFLICT", `缺少 revision ${revision} 的快照`);
  }
  // 该 revision 对应的账目（revision 每次生效转移唯一）。
  const entry = state.idempotency.find((e) => e.revision === revision);
  if (!entry) {
    throw new BuffettFlowError("IDEMPOTENCY_KEY_CONFLICT", `缺少 revision ${revision} 的幂等账目`);
  }
  return deepFreeze({
    ...cloneSnapshotCore(state.snapshotCores[index].core),
    idempotency: [...state.snapshotCores[index].core.idempotency.map((e) => ({ ...e })), { ...entry }],
    snapshotCores: state.snapshotCores.slice(0, index + 1).map((snapshot) => ({
      revision: snapshot.revision,
      core: cloneSnapshotCore(snapshot.core),
    })),
  });
}

// ─── 创建（P0） ──────────────────────────────────────────────────────────────

export function createBuffettRun(input: CreateBuffettRunInput): BuffettRunState {
  if (typeof input.runId !== "string" || input.runId.trim() === "") {
    throw new BuffettFlowError("INVALID_INPUT", "runId 必须为非空字符串");
  }
  if (input.inputSchemaVersion !== BUFFETT_INPUT_SCHEMA_VERSION) {
    throw new BuffettFlowError(
      "INVALID_INPUT_SCHEMA_VERSION",
      `inputSchemaVersion 必须为 ${BUFFETT_INPUT_SCHEMA_VERSION}，收到 ${String(input.inputSchemaVersion)}`,
    );
  }
  if (!Array.isArray(input.evidence)) {
    throw new BuffettFlowError("INVALID_INPUT", "evidence 必须为数组");
  }
  if (input.subject !== null && typeof input.subject !== "object") {
    throw new BuffettFlowError("INVALID_INPUT", "subject 必须为对象或 null");
  }

  const base: BuffettRunState = {
    resultKind: "workflow-state",
    runId: input.runId,
    revision: 0,
    version: { ...BUFFETT_WORKFLOW_VERSION },
    phase: "P0",
    inputSchemaVersion: input.inputSchemaVersion,
    subject: input.subject ? { ...input.subject } : null,
    subjectComplete: isSubjectComplete(input.subject),
    gates: [
      { gate: "G2", status: "not-run", items: [] },
      { gate: "G3", status: "not-run", items: [] },
    ],
    evidence: storeEvidence(input.evidence),
    recommendedSkillIds: [],
    selectedSkillIds: [],
    childRuns: [],
    childRunIds: [],
    breakers: [],
    limitations: [],
    overrides: [],
    reportStatus: "pending",
    blockers: [],
    transitions: [],
    idempotency: [],
    snapshotCores: [],
  };

  if (input.idempotencyKey === undefined) {
    return deepFreeze(base);
  }
  const key = CREATE_KEY_PREFIX + input.idempotencyKey;
  const payload = canonicalJson({
    runId: input.runId,
    inputSchemaVersion: input.inputSchemaVersion,
    subject: input.subject,
    evidence: input.evidence,
  });
  const entry: IdempotencyEntry = deepFreeze({
    idempotencyKey: key,
    canonicalPayload: payload,
    revision: 0,
  });
  const state: BuffettRunState = deepFreeze({
    ...base,
    idempotency: [entry],
    snapshotCores: [makeSnapshotCore({ ...base, revision: 0 })],
  });
  return state;
}

/** 创建幂等重放：同键同载荷返回首次结果状态；不同载荷抛 IDEMPOTENCY_KEY_CONFLICT。 */
export function replayCreateBuffettRun(
  prior: BuffettRunState,
  input: CreateBuffettRunInput,
): BuffettRunState {
  if (input.idempotencyKey === undefined) {
    throw new BuffettFlowError("IDEMPOTENCY_KEY_CONFLICT", "重放创建必须携带同一 idempotencyKey");
  }
  const entry = prior.idempotency.find((e) => e.idempotencyKey === CREATE_KEY_PREFIX + input.idempotencyKey);
  if (!entry) {
    throw new BuffettFlowError("IDEMPOTENCY_KEY_CONFLICT", "创建幂等键未登记");
  }
  const payload = canonicalJson({
    runId: input.runId,
    inputSchemaVersion: input.inputSchemaVersion,
    subject: input.subject,
    evidence: input.evidence,
  });
  if (entry.canonicalPayload !== payload) {
    throw new BuffettFlowError(
      "IDEMPOTENCY_KEY_CONFLICT",
      `创建幂等键 ${input.idempotencyKey} 已绑定不同载荷`,
    );
  }
  return rebuildFromSnapshot(prior, entry.revision);
}

// ─── 共享 envelope 投影 ──────────────────────────────────────────────────────

/** 投影为 playground 共享 WorkflowRunResult（扩展字段见 BuffettRunState 本体）。 */
export function toWorkflowRunResult(state: BuffettRunState) {
  return {
    resultKind: "workflow-state" as const,
    runId: state.runId,
    revision: state.revision,
    version: state.version,
    phase: state.phase,
    gates: state.gates,
    evidence: state.evidence,
    recommendedSkillIds: state.recommendedSkillIds,
    childRunIds: state.childRunIds,
    blockers: state.blockers,
  };
}

// ─── 转移 ────────────────────────────────────────────────────────────────────

export function applyBuffettTransition(
  state: BuffettRunState,
  action: BuffettAction,
  options: ApplyOptions,
): BuffettRunState {
  if (options.expectedRevision !== state.revision) {
    throw new BuffettFlowError(
      "WORKFLOW_REVISION_CONFLICT",
      `expectedRevision ${options.expectedRevision} != 当前 revision ${state.revision}；状态未变更`,
    );
  }

  const key = options.idempotencyKey;
  if (key === undefined) {
    return reduce(state, action, undefined);
  }
  const scopedKey = TRANSITION_KEY_PREFIX + key;
  const payload = canonicalJson(action);
  const entry = state.idempotency.find((e) => e.idempotencyKey === scopedKey);
  if (entry) {
    if (entry.canonicalPayload !== payload) {
      throw new BuffettFlowError(
        "IDEMPOTENCY_KEY_CONFLICT",
        `幂等键 ${key} 已绑定不同动作载荷`,
      );
    }
    return rebuildFromSnapshot(state, entry.revision);
  }
  return reduce(state, action, scopedKey);
}

// ─── 核心 reduce（显式动作，禁止跳相） ───────────────────────────────────────

function reduce(state: BuffettRunState, action: BuffettAction, scopedKey: string | undefined): BuffettRunState {
  switch (action.type) {
    case "complete-identity": {
      requirePhase(state, "P0", action.type);
      if (!isSubjectComplete(state.subject)) {
        throw new BuffettFlowError("SUBJECT_INCOMPLETE", "subject 不完备，不能进入 P1");
      }
      const next: BuffettRunState = {
        ...cloneState(state),
        phase: "P1",
        subjectComplete: true,
        recommendedSkillIds: recommendSkillIds(state.subject!.name),
      };
      return commit(state, next, action, "P0", "P1", scopedKey);
    }

    case "evaluate-gate": {
      if (action.gate === "G2") {
        requirePhase(state, "P1", "evaluate-gate-g2");
        const result = evaluateG2(state);
        const passed = result.status === "pass";
        const next: BuffettRunState = {
          ...cloneState(state),
          phase: passed ? "P2" : "P1",
          gates: setGate(state.gates, result),
        };
        next.blockers = blockersFromGates(next);
        return commit(state, next, action, "P1", passed ? "P2" : "P1", scopedKey);
      }
      requirePhase(state, "P4", "evaluate-gate-g3");
      const result = evaluateG3(state);
      const passed = result.status === "pass";
      const next: BuffettRunState = {
        ...cloneState(state),
        phase: passed ? "P5" : "P4",
        gates: setGate(state.gates, result),
        // G3 未通过绝不产生 ready；仅通过为 ready。
        reportStatus: passed ? "ready" : "blocked",
      };
      next.blockers = blockersFromGates(next);
      return commit(state, next, action, "P4", passed ? "P5" : "P4", scopedKey);
    }

    case "select-skills": {
      requirePhase(state, "P2", action.type);
      for (const skillId of action.skillIds) {
        if (!LEGAL_DOWNSTREAM_SKILL_IDS.includes(skillId)) {
          throw new BuffettFlowError(
            "ILLEGAL_SKILL_ID",
            `非法下游 skill：${skillId}；合法集合为 ${LEGAL_DOWNSTREAM_SKILL_IDS.join(", ")}`,
          );
        }
      }
      const next: BuffettRunState = {
        ...cloneState(state),
        selectedSkillIds: [...new Set(action.skillIds)],
      };
      return commit(state, next, action, "P2", "P2", scopedKey);
    }

    case "create-child-run": {
      requirePhases(state, ["P1", "P2"], action.type);
      if (!LEGAL_DOWNSTREAM_SKILL_IDS.includes(action.skillId)) {
        throw new BuffettFlowError("ILLEGAL_SKILL_ID", `非法下游 skill：${action.skillId}`);
      }
      if (!state.recommendedSkillIds.includes(action.skillId)) {
        throw new BuffettFlowError(
          "CHILD_SKILL_MISMATCH",
          `确定性推荐为 [${state.recommendedSkillIds.join(", ")}]，禁止创建 ${action.skillId} 子运行`,
        );
      }
      // fail-closed：final 仅在 P2（即 G2 已通过）可创建；P1 可记录 draft/sandbox。
      if (action.mode === "final") {
        requirePhase(state, "P2", action.type);
      }
      if (state.childRunIds.includes(action.childRunId)) {
        throw new BuffettFlowError("CHILD_RUN_DUPLICATE", `子运行已存在：${action.childRunId}`);
      }
      const child: ChildRunRecord = {
        childRunId: action.childRunId,
        skillId: action.skillId,
        mode: action.mode,
        status: "created",
        checks: [],
      };
      // 仅 P2 的创建进入 P3；P1 的 draft/sandbox 记录停留在 P1（不跳过 P2/G2）。
      const toPhase = state.phase === "P2" ? "P3" : "P1";
      const next: BuffettRunState = {
        ...cloneState(state),
        childRuns: [...state.childRuns, child],
        childRunIds: [...state.childRunIds, child.childRunId],
        phase: toPhase,
      };
      return commit(state, next, action, state.phase, toPhase, scopedKey);
    }

    case "attach-child-run": {
      requirePhase(state, "P3", action.type);
      const index = state.childRuns.findIndex((child) => child.childRunId === action.childRunId);
      if (index === -1) {
        throw new BuffettFlowError("CHILD_RUN_NOT_FOUND", `子运行不存在：${action.childRunId}`);
      }
      const updated: ChildRunRecord = {
        ...state.childRuns[index],
        status: action.status,
        checks: action.checks ? action.checks.map((audit) => ({ ...audit })) : [],
        ...(action.terminalShare !== undefined ? { terminalShare: action.terminalShare } : {}),
      };
      const next: BuffettRunState = {
        ...cloneState(state),
        childRuns: state.childRuns.map((child, i) => (i === index ? updated : child)),
      };
      return commit(state, next, action, "P3", "P3", scopedKey);
    }

    case "enter-p4": {
      requirePhase(state, "P3", action.type);
      const next: BuffettRunState = { ...cloneState(state), phase: "P4" };
      return commit(state, next, action, "P3", "P4", scopedKey);
    }

    case "record-breaker": {
      requirePhase(state, "P4", action.type);
      const recorded = state.breakers.map((breaker) => breaker.breakerId);
      const expected = BREAKER_ORDER[recorded.length];
      if (expected === undefined) {
        throw new BuffettFlowError("BREAKER_OUT_OF_ORDER", "8 项 breaker 已全部记录");
      }
      if (action.breakerId !== expected) {
        throw new BuffettFlowError(
          "BREAKER_OUT_OF_ORDER",
          `breaker 必须按 T4→T1→T2→T3→T5→T6→T7→T8 记录；下一项为 ${expected}，收到 ${action.breakerId}`,
        );
      }
      const breaker: BreakerRecord = {
        breakerId: action.breakerId,
        status: action.status,
        ...(action.note !== undefined ? { note: action.note } : {}),
      };
      const next: BuffettRunState = { ...cloneState(state), breakers: [...state.breakers, breaker] };
      return commit(state, next, action, "P4", "P4", scopedKey);
    }

    case "record-limitation": {
      requirePhase(state, "P4", action.type);
      if (typeof action.text !== "string" || action.text.trim() === "") {
        throw new BuffettFlowError("INVALID_INPUT", "limitation 文本不能为空");
      }
      const next: BuffettRunState = { ...cloneState(state), limitations: [...state.limitations, action.text] };
      return commit(state, next, action, "P4", "P4", scopedKey);
    }

    case "override-g3": {
      // 先判 G3 失败（ready 不可被覆盖出 conditional），再判相位。
      const g3 = state.gates.find((gate) => gate.gate === "G3");
      if (!g3 || g3.status !== "fail") {
        throw new BuffettFlowError(
          "OVERRIDE_NOT_ALLOWED",
          "仅 G3 已评估且失败时允许 override；G3 通过时不存在 blocked 报告可覆盖",
        );
      }
      requirePhase(state, "P4", action.type);
      const invalid =
        typeof action.operator !== "string" || action.operator.trim() === "" ||
        typeof action.reason !== "string" || action.reason.trim() === "" ||
        !Array.isArray(action.remainingRisks) || action.remainingRisks.length === 0 ||
        action.remainingRisks.some((risk) => typeof risk !== "string" || risk.trim() === "") ||
        typeof action.timestamp !== "string" || !isIsoTimestamp(action.timestamp);
      if (invalid) {
        throw new BuffettFlowError(
          "OVERRIDE_INVALID",
          "override 需要非空 operator、ISO 8601 timestamp、reason 与 remainingRisks（至少一条）",
        );
      }
      const override: OverrideRecord = {
        operator: action.operator,
        timestamp: action.timestamp,
        reason: action.reason,
        remainingRisks: [...action.remainingRisks],
      };
      // blocked → conditional；G3 失败项 / breaker / limitation / evidence 全部原样保留。
      const next: BuffettRunState = {
        ...cloneState(state),
        overrides: [...state.overrides, override],
        reportStatus: "conditional",
      };
      return commit(state, next, action, "P4", "P4", scopedKey);
    }

    default: {
      const exhaustive: never = action;
      throw new BuffettFlowError("INVALID_ACTION", `未知动作：${JSON.stringify(exhaustive)}`);
    }
  }
}

function requirePhases(
  state: BuffettRunState,
  phases: BuffettRunState["phase"][],
  actionType: string,
): void {
  if (!phases.includes(state.phase)) {
    throw new BuffettFlowError(
      "INVALID_PHASE",
      `动作 ${actionType} 仅允许在 ${phases.join("/")} 执行，当前 ${state.phase}（禁止跳相）`,
    );
  }
}

function requirePhase(
  state: BuffettRunState,
  phase: BuffettRunState["phase"],
  actionType: string,
): void {
  if (state.phase !== phase) {
    throw new BuffettFlowError(
      "INVALID_PHASE",
      `动作 ${actionType} 仅允许在 ${phase} 执行，当前 ${state.phase}（禁止跳相）`,
    );
  }
}

function setGate(
  gates: BuffettRunState["gates"],
  result: ReturnType<typeof evaluateG2>,
): BuffettRunState["gates"] {
  return gates.map((gate) => (gate.gate === result.gate ? result : gate));
}

/**
 * 提交：revision 恰好 +1、追加 transition 审计；若带幂等键，
 * 同时登记账目与 snapshot core，使同键重放可得精确结果。
 */
function commit(
  prior: BuffettRunState,
  next: BuffettRunState,
  action: BuffettAction,
  fromPhase: BuffettRunState["phase"],
  toPhase: BuffettRunState["phase"],
  scopedKey: string | undefined,
): BuffettRunState {
  const revision = prior.revision + 1;
  const record: TransitionAuditRecord = {
    sequence: prior.transitions.length + 1,
    revision,
    actionType:
      action.type === "evaluate-gate"
        ? action.gate === "G2"
          ? "evaluate-gate-g2"
          : "evaluate-gate-g3"
        : action.type,
    idempotencyKey: scopedKey ?? "",
    canonicalPayload: canonicalJson(action),
    fromPhase,
    toPhase,
  };
  const committed: BuffettRunState = {
    ...next,
    revision,
    transitions: [...next.transitions, record],
  };
  if (scopedKey === undefined) {
    return deepFreeze(committed);
  }
  const entry: IdempotencyEntry = deepFreeze({
    idempotencyKey: scopedKey,
    canonicalPayload: canonicalJson(action),
    revision,
  });
  return deepFreeze({
    ...committed,
    idempotency: [...committed.idempotency, entry],
    snapshotCores: [...committed.snapshotCores, makeSnapshotCore(committed)],
  });
}
