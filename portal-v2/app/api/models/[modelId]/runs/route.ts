import { NextRequest } from "next/server";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { getModel } from "@/lib/engine/registry";
import { executeDurableRun } from "@/lib/runs/service";
import { consumeRunRateLimit, serverRunStore } from "@/lib/runs/server";
import {
  correlationId,
  privateHeaders,
  runErrorResponse,
  runPersistenceEnabled,
  runRateLimitUnavailableResponse,
} from "@/lib/runs/http";
import { skillIdForModel } from "@/lib/playground/registry";
import type { SkillRunMetadata } from "@/lib/runs/service";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * Fix-2（复审修复）：对已发布 skill 映射的模型（当前 blth-dcf → equity.blth-dcf），
 * 把请求级 skill 身份（context / parentRunId）随 run 提交；executeDurableRun 会在
 * 计算成功后从结果携带的 BLTH 审计 envelope 派生 checks / warnings /
 * sourceReferences / versionTuple 一并持久化（migration 0010 列）。
 */
function requestSkillMetadata(
  modelId: string,
  payload: Record<string, unknown>,
): SkillRunMetadata | undefined {
  const skillId = skillIdForModel(modelId);
  if (!skillId) return undefined;
  const context =
    payload.context !== null && typeof payload.context === "object" && !Array.isArray(payload.context)
      ? (payload.context as Record<string, unknown>)
      : undefined;
  return {
    skillId,
    runtimeKind: "model",
    parentRunId: typeof payload.parentRunId === "string" ? payload.parentRunId : undefined,
    context,
  };
}

function accessResponse(error: unknown, id: string): Response | null {
  const response = accessErrorResponse(error);
  if (!response) return null;
  return Response.json(
    { code: response.status === 401 ? "UNAUTHENTICATED" : "NOT_ENTITLED", error: "访问被拒绝", correlationId: id },
    { status: response.status, headers: privateHeaders(id) },
  );
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ modelId: string }> },
) {
  const id = correlationId(request);
  const { modelId } = await params;
  let user: Awaited<ReturnType<typeof assertEntitled>>;
  try {
    user = await assertEntitled("model", modelId);
  } catch (error) {
    const response = accessResponse(error, id);
    if (response) return response;
    return runErrorResponse(error, id);
  }
  const model = getModel(modelId);
  if (!model) {
    return Response.json(
      { code: "MODEL_NOT_FOUND", error: "模型不存在", correlationId: id },
      { status: 404, headers: privateHeaders(id) },
    );
  }
  if (!runPersistenceEnabled()) {
    return Response.json(
      { code: "RUN_PERSISTENCE_DISABLED", error: "运行记录功能尚未启用", correlationId: id, retriable: false },
      { status: 503, headers: privateHeaders(id) },
    );
  }
  try {
    if (!await consumeRunRateLimit(user.id, "submit")) {
      return Response.json(
        { code: "RATE_LIMITED", error: "运行请求过于频繁，请稍后再试", correlationId: id, retriable: true },
        { status: 429, headers: privateHeaders(id) },
      );
    }
  } catch {
    console.error(JSON.stringify({ event: "run.rate_limit_unavailable", correlationId: id, modelId }));
    return runRateLimitUnavailableResponse(id);
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      { code: "INVALID_REQUEST", error: "请求体无效", correlationId: id, retriable: false },
      { status: 400, headers: privateHeaders(id) },
    );
  }
  const payload = body as Record<string, unknown>;
  if (typeof payload.idempotencyKey !== "string") {
    return Response.json(
      { code: "IDEMPOTENCY_KEY_REQUIRED", error: "必须提供 idempotencyKey", correlationId: id, retriable: false },
      { status: 400, headers: privateHeaders(id) },
    );
  }

  try {
    const result = await executeDurableRun({
      model,
      rawInputs: payload.inputs ?? {},
      dataSnapshots: payload.dataSnapshots,
      userId: user.id,
      idempotencyKey: payload.idempotencyKey,
      correlationId: id,
      store: serverRunStore(),
      skill: requestSkillMetadata(modelId, payload),
      telemetry: (event) => console.info(JSON.stringify(event)),
    });
    return Response.json(result, {
      status: result.deduplicated ? 200 : 201,
      headers: privateHeaders(id),
    });
  } catch (error) {
    return runErrorResponse(error, id);
  }
}
