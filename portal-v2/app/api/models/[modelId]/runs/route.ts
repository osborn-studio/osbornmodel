import { NextRequest } from "next/server";
import { assertModelAccess, accessErrorResponse } from "@/lib/auth-server";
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
import { modelSkillMetadata, parseModelRunHandoff, type ModelRunHandoff } from "@/lib/runs/model-skill";
import type { ModelDefinition } from "@/lib/engine/types";
import type { SkillRunMetadata } from "@/lib/runs/service";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * Fix-2（复审修复）：对已发布 skill 映射的模型（当前 blth-dcf → equity.blth-dcf），
 * 把请求级 skill 身份（context / parentRunId）随 run 提交；executeDurableRun 会在
 * 计算成功后从结果携带的 BLTH 审计 envelope 派生 checks / warnings /
 * sourceReferences / versionTuple 一并持久化（migration 0010 列）。
 *
 * WP-23 复审修复：改用 lib/runs/model-skill 共享组装——真实 workbench 提交
 * （不带 context）也持久化默认 context 与完整版本元组（含 sourceModelVersion）。
 */
function requestSkillMetadata(
  model: ModelDefinition,
  payload: Record<string, unknown>,
  handoff?: ModelRunHandoff,
): SkillRunMetadata | undefined {
  return modelSkillMetadata(model, payload, handoff);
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
  let user: Awaited<ReturnType<typeof assertModelAccess>>;
  try {
    user = await assertModelAccess(modelId);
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

  // WP-2E Buffett handoff：严格解析顶层成对 canonical UUID；任何无效形态
  //（缺一、非 canonical、保留键出现在客户端 context、试图携带 owner 身份）
  // 都在计算/持久化之前以单一 400 拒绝，不暴露工作流运行是否存在。
  const { handoff, error: handoffError } = parseModelRunHandoff(payload);
  if (handoffError) {
    return Response.json(
      { code: "HANDOFF_INVALID", error: "工作流关联参数无效", correlationId: id, retriable: false },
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
      skill: requestSkillMetadata(model, payload, handoff),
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
