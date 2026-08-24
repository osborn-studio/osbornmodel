/**
 * WP-2D：POST /api/workflows/buffett-system-flow/runs/[runId]/transitions —— 转移。
 *
 * 公共 action 枚举在 http 层确定性映射到已验收内核动作（无文本解释）；
 * 客户端永不提交原始内核 action 对象或 owner 身份（override 操作者由会话派生）。
 */
import { AccessError, assertSkill } from "@/lib/auth-server";
import { transitionBuffettWorkflowRun } from "@/lib/workflows/buffett-system-flow/service";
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
  parseBuffettTransitionRequest,
  requireBuffettRunIdParam,
} from "@/lib/workflows/buffett-system-flow/http";
import {
  consumeBuffettWorkflowRateLimit,
  serverBuffettWorkflowStore,
} from "@/lib/workflows/buffett-system-flow/server";

export const dynamic = "force-dynamic";

export async function POST(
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
    if (!(await consumeBuffettWorkflowRateLimit(user.id, "transition"))) {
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

  const body = await request.json().catch(() => null);
  let parsed;
  try {
    parsed = parseBuffettTransitionRequest(body, { operatorId: user.id });
  } catch (error) {
    return buffettErrorResponse(error, id);
  }

  try {
    const result = await transitionBuffettWorkflowRun({
      store: serverBuffettWorkflowStore(),
      ownerId: user.id,
      runId,
      rawAction: parsed.action,
      expectedRevision: parsed.expectedRevision,
      idempotencyKey: parsed.idempotencyKey,
    });
    return Response.json(result, { status: 200, headers: buffettPrivateHeaders(id) });
  } catch (error) {
    return buffettErrorResponse(error, id);
  }
}
