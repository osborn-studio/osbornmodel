/**
 * WP-2D：POST /api/workflows/buffett-system-flow/runs —— Buffett workflow run 创建。
 *
 * 边界顺序：grant（assertSkill）→ 特性开关 fail-closed → 原子限流 → 契约解析
 * （runId 服务端生成；拒绝 runId/userId/ownerId 注入）→ 组合边界
 * （serverBuffettWorkflowStore + createBuffettWorkflowRun）。本路由永不接触
 * service-role 客户端；ownerId 唯一来源是已验证会话。
 */
import { randomUUID } from "node:crypto";
import { AccessError, assertSkill } from "@/lib/auth-server";
import {
  consumeBuffettWorkflowRateLimit,
  serverBuffettWorkflowStore,
} from "@/lib/workflows/buffett-system-flow/server";
import { createBuffettWorkflowRun } from "@/lib/workflows/buffett-system-flow/service";
import type { BuffettWorkflowStore } from "@/lib/workflows/buffett-system-flow/store";
import {
  BUFFETT_HTTP_SKILL_ID,
  buffettAccessDeniedResponse,
  buffettCorrelationId,
  buffettErrorResponse,
  buffettPrivateHeaders,
  buffettRateLimitedResponse,
  buffettRateUnavailableResponse,
  buffettWorkflowDisabledResponse,
  buffettWorkflowEnabled,
  parseBuffettCreateRequest,
} from "@/lib/workflows/buffett-system-flow/http";

export const dynamic = "force-dynamic";

/** 可注入边界（集成测试用真实 service + 内存 store / 确定性 runId 生成器）。 */
export interface BuffettCreateRouteDeps {
  store?: BuffettWorkflowStore;
  newRunId?: () => string;
}

export async function handleBuffettCreate(
  request: Request,
  deps: BuffettCreateRouteDeps = {},
): Promise<Response> {
  const id = buffettCorrelationId(request);
  let user: Awaited<ReturnType<typeof assertSkill>>;
  try {
    user = await assertSkill(BUFFETT_HTTP_SKILL_ID);
  } catch (error) {
    if (error instanceof AccessError) {
      return buffettAccessDeniedResponse(error.status, id);
    }
    return buffettErrorResponse(error, id);
  }
  if (!buffettWorkflowEnabled()) {
    return buffettWorkflowDisabledResponse(id);
  }
  try {
    if (!(await consumeBuffettWorkflowRateLimit(user.id, "create"))) {
      return buffettRateLimitedResponse(id);
    }
  } catch (error) {
    console.error(JSON.stringify({ event: "buffett.rate_limit_unavailable", correlationId: id }));
    return buffettRateUnavailableResponse(id);
  }

  const body = await request.json().catch(() => null);
  let parsed;
  try {
    parsed = parseBuffettCreateRequest(body);
  } catch (error) {
    return buffettErrorResponse(error, id);
  }

  const runId = (deps.newRunId ?? randomUUID)();
  try {
    const result = await createBuffettWorkflowRun({
      store: deps.store ?? serverBuffettWorkflowStore(),
      ownerId: user.id,
      runId,
      idempotencyKey: parsed.idempotencyKey,
      rawCreateInput: { runId, ...parsed },
    });
    return Response.json(result, {
      status: result.deduplicated ? 200 : 201,
      headers: buffettPrivateHeaders(id),
    });
  } catch (error) {
    return buffettErrorResponse(error, id);
  }
}

export async function POST(request: Request): Promise<Response> {
  return handleBuffettCreate(request);
}
