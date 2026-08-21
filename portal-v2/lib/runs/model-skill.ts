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

export function modelSkillMetadata(
  model: ModelDefinition,
  payload: Record<string, unknown>,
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
    context,
    // 完整版本元组（skillVersion/engineVersion/schema 版本/sourceModelVersion/
    // releaseDigest）取自 playground registry；服务端注入，客户端不可伪造提升。
    versionTuple: getPlayground(skillId)?.version as Record<string, unknown> | undefined,
  };
}
