/**
 * WP-23 复审修复：模型 durable run 的 skill 身份组装（compute/runs 两个路由共用）。
 *
 * 关键不变量：真实 workbench 提交（浏览器只发 inputs + idempotencyKey）也必须
 * 持久化完整运行上下文——context（entityId/currency/unit）与完整版本元组
 *（含 sourceModelVersion，来自 playground registry 单一来源），而不是依赖
 * 测试 payload 显式携带。路由端缺省补齐后交给 executeDurableRun /
 * withDerivedAuditMetadata 持久化（migration 0010 列）。
 */
import type { ModelDefinition } from "@/lib/engine/types";
import { getPlayground, skillIdForModel } from "@/lib/playground/registry";
import type { SkillRunMetadata } from "@/lib/runs/service";

/** workbench 默认运行上下文（与 CoreAuditView adapter 的 context 同一口径）。 */
function defaultContext(model: ModelDefinition): Record<string, unknown> {
  return {
    entityId: model.id,
    currency: model.currency,
    unit: `${model.currency}/share`,
  };
}

/**
 * WP-2E Buffett 工作流 → 模型子运行 handoff：保留在 context 中的两个键，
 * 仅由服务端在归一化 context 时写入；客户端 context 携带它们即 400。
 */
export const MODEL_RUN_HANDOFF_CONTEXT_KEYS = ["parentWorkflowRunId", "workflowChildRunId"] as const;

export interface ModelRunHandoff {
  parentWorkflowRunId: string;
  workflowChildRunId: string;
}

export interface ModelRunHandoffParse {
  handoff?: ModelRunHandoff;
  /** 存在即无效（单一稳定原因，不区分缺失/越权/不存在，避免存在性探测）。 */
  error?: "HANDOFF_INVALID";
}

/** 严格小写十六进制 canonical UUID（与迁移 0016 触发器同一口径）。 */
export const CANONICAL_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isCanonicalUuid(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_UUID_PATTERN.test(value);
}

/**
 * 顶层 all-or-nothing handoff 对解析（strict）：
 *  - 只接受顶层 parentWorkflowRunId + workflowChildRunId 成对的 canonical UUID；
 *  - 只出现其一、非字符串、非 canonical（含大写）→ HANDOFF_INVALID；
 *  - 客户端 context 内出现任一保留键 → HANDOFF_INVALID（保留键只能由服务端合并）；
 *  - 不接受任何 owner 身份字段（userId/user 等不属于 handoff，绝不读取）；
 *  - 两者都缺席 → 无 handoff，旧行为不变。
 */
export function parseModelRunHandoff(payload: Record<string, unknown>): ModelRunHandoffParse {
  const hasParent = "parentWorkflowRunId" in payload;
  const hasChild = "workflowChildRunId" in payload;
  const context =
    payload.context !== null && typeof payload.context === "object" && !Array.isArray(payload.context)
      ? (payload.context as Record<string, unknown>)
      : null;
  if (context && MODEL_RUN_HANDOFF_CONTEXT_KEYS.some((key) => key in context)) {
    return { error: "HANDOFF_INVALID" };
  }
  if (!hasParent && !hasChild) return {};
  if (!hasParent || !hasChild) return { error: "HANDOFF_INVALID" };
  const parent = payload.parentWorkflowRunId;
  const child = payload.workflowChildRunId;
  if (!isCanonicalUuid(parent) || !isCanonicalUuid(child)) return { error: "HANDOFF_INVALID" };
  return { handoff: { parentWorkflowRunId: parent, workflowChildRunId: child } };
}

export function modelSkillMetadata(
  model: ModelDefinition,
  payload: Record<string, unknown>,
  handoff?: ModelRunHandoff,
): SkillRunMetadata | undefined {
  const skillId = skillIdForModel(model.id);
  if (!skillId) return undefined;
  const context =
    payload.context !== null && typeof payload.context === "object" && !Array.isArray(payload.context)
      ? (payload.context as Record<string, unknown>)
      : defaultContext(model);
  return {
    skillId,
    runtimeKind: "model",
    parentRunId: typeof payload.parentRunId === "string" ? payload.parentRunId : undefined,
    // handoff 保留键只在此处（服务端）合并进归一化 context；DB 端由迁移 0016
    // 触发器据此派生 parent_workflow_run_id / workflow_child_run_id 并校验。
    context: handoff
      ? { ...context, parentWorkflowRunId: handoff.parentWorkflowRunId, workflowChildRunId: handoff.workflowChildRunId }
      : context,
    // 完整版本元组（skillVersion/engineVersion/schema 版本/sourceModelVersion/
    // releaseDigest）取自 playground registry；服务端注入，客户端不可伪造提升。
    versionTuple: getPlayground(skillId)?.version as Record<string, unknown> | undefined,
  };
}
