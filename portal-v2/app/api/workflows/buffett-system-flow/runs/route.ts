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
import { createBuffettWorkflowRun, listBuffettWorkflowRuns } from "@/lib/workflows/buffett-system-flow/service";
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

// ─── WP-30/31/33：GET /api/workflows/buffett-system-flow/runs?limit=… ─────────
// owner-only 历史列表：grant（assertSkill）→ 开关 fail-closed → 专用原子
// list 限流 → 严格 limit（1-25，缺省 10）→ service.listRuns（owner 过滤 +
// updatedAt/id 稳定排序 + state fail-closed 解码）。响应只含安全摘要 DTO。

export async function handleBuffettList(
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
    if (!(await consumeBuffettWorkflowRateLimit(user.id, "list"))) {
      return buffettRateLimitedResponse(id);
    }
  } catch (error) {
    console.error(JSON.stringify({ event: "buffett.rate_limit_unavailable", correlationId: id }));
    return buffettRateUnavailableResponse(id);
  }

  const rawLimit = new URL(request.url).searchParams.get("limit");
  let limit = 10;
  if (rawLimit !== null) {
    if (!/^-?\d+$/.test(rawLimit) || !Number.isSafeInteger(Number(rawLimit))) {
      return Response.json(
        { code: "INVALID_REQUEST", error: "limit 必须为 1-25 的整数", correlationId: id, retriable: false },
        { status: 400, headers: buffettPrivateHeaders(id) },
      );
    }
    limit = Number(rawLimit);
  }
  if (limit < 1 || limit > 25) {
    return Response.json(
      { code: "INVALID_REQUEST", error: "limit 必须为 1-25 的整数", correlationId: id, retriable: false },
      { status: 400, headers: buffettPrivateHeaders(id) },
    );
  }

  try {
    const items = await listBuffettWorkflowRuns({
      store: deps.store ?? serverBuffettWorkflowStore(),
      ownerId: user.id,
      limit,
    });
    return Response.json(
      { schemaVersion: "1.0.0", skillId: BUFFETT_HTTP_SKILL_ID, items },
      { headers: buffettPrivateHeaders(id) },
    );
  } catch (error) {
    return buffettErrorResponse(error, id);
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleBuffettList(request);
}
