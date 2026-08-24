/**
 * WP-2D：GET /api/workflows/buffett-system-flow/runs/[runId] —— owner 读取。
 *
 * ownerId 唯一来源是已验证会话；跨 owner 与不存在的 run 在存储/服务边界
 * 不可区分（同一 RUN_NOT_FOUND → 404）。路径 runId 必须为规范 UUID。
 */
import { AccessError, assertSkill } from "@/lib/auth-server";
import { getBuffettWorkflowRun } from "@/lib/workflows/buffett-system-flow/service";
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
  requireBuffettRunIdParam,
} from "@/lib/workflows/buffett-system-flow/http";
import {
  consumeBuffettWorkflowRateLimit,
  serverBuffettWorkflowStore,
} from "@/lib/workflows/buffett-system-flow/server";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ runId: string }> },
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
    if (!(await consumeBuffettWorkflowRateLimit(user.id, "detail"))) {
      return buffettRateLimitedResponse(id);
    }
  } catch (error) {
    console.error(JSON.stringify({ event: "buffett.rate_limit_unavailable", correlationId: id }));
    return buffettRateUnavailableResponse(id);
  }

  const { runId } = await params;
  try {
    requireBuffettRunIdParam(runId);
  } catch (error) {
    return buffettErrorResponse(error, id);
  }

  try {
    const result = await getBuffettWorkflowRun({
      store: serverBuffettWorkflowStore(),
      ownerId: user.id,
      runId,
    });
    return Response.json(result, { status: 200, headers: buffettPrivateHeaders(id) });
  } catch (error) {
    return buffettErrorResponse(error, id);
  }
}
