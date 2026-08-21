import { NextRequest } from "next/server";
import { getModel } from "@/lib/engine/registry";
import { validateInputs } from "@/lib/engine/validate";
import { crossValidateModel } from "@/lib/engine/cross-field";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { executeDurableRun, type SkillRunMetadata } from "@/lib/runs/service";
import { consumeRunRateLimit, serverRunStore } from "@/lib/runs/server";
import { skillIdForModel } from "@/lib/playground/registry";
import {
  correlationId,
  privateHeaders,
  runErrorResponse,
  runPersistenceEnabled,
  runRateLimitUnavailableResponse,
} from "@/lib/runs/http";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * 黑匣子入口：输入发往服务端，公式仅在此执行，结果回传。
 * 浏览器永远拿不到 compute 源码。
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ modelId: string }> },
) {
  const { modelId } = await params;
  // 黑匣子防线：必须是有效登录会话且对该模型有权限才能调用计算。
  let user: Awaited<ReturnType<typeof assertEntitled>>;
  try {
    user = await assertEntitled("model", modelId);
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const model = getModel(modelId);
  if (!model) return Response.json({ error: "模型不存在" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return Response.json({ error: "请求体无效" }, { status: 400 });
  }
  const payload = body as Record<string, unknown>;
  const inputs = payload.inputs ?? body;

  // Rollout-off preserves the exact legacy response/result bytes. Once the owner-approved
  // persistence flag is enabled, this route becomes an adapter to the same fail-closed
  // durable service as POST /runs; it never returns an unsaved result.
  if (runPersistenceEnabled()) {
    const id = correlationId(request);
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
    const suppliedKey = payload.idempotencyKey ?? request.headers.get("idempotency-key");
    const idempotencyKey = typeof suppliedKey === "string" ? suppliedKey : `legacy:${crypto.randomUUID()}`;
    const durableInputs = payload.inputs ?? Object.fromEntries(
      Object.entries(payload).filter(([key]) => key !== "idempotencyKey" && key !== "dataSnapshots"),
    );
    try {
      const skillId = skillIdForModel(modelId);
      const skill: SkillRunMetadata | undefined = skillId
        ? { skillId, runtimeKind: "model" }
        : undefined;
      const durable = await executeDurableRun({
        model,
        rawInputs: durableInputs,
        dataSnapshots: payload.dataSnapshots,
        userId: user.id,
        idempotencyKey,
        correlationId: id,
        store: serverRunStore(),
        skill,
        telemetry: (event) => console.info(JSON.stringify(event)),
      });
      return Response.json({
        result: durable.result,
        modelVersion: durable.modelVersion,
        runId: durable.runId,
        createdAt: durable.createdAt,
        provenanceStatus: durable.provenanceStatus,
      }, { headers: privateHeaders(id) });
    } catch (error) {
      return runErrorResponse(error, id);
    }
  }

  const v = validateInputs(model, inputs);
  if (!v.ok) {
    return Response.json({ error: "输入校验失败", details: v.errors }, { status: 422 });
  }
  // WP-28：跨字段业务约束与 durable 路径同一套规则（如 blth-dcf 的 WACC>g → 422）。
  // Fix-5：透传 typed error code（WACC_NOT_GREATER_THAN_G / SHARES_NOT_POSITIVE），
  // 与 durable-run 边界（runErrorResponse）返回同一错误码，不折叠为 INPUT_INVALID。
  const crossErrors = crossValidateModel(model, v.data);
  if (crossErrors.length > 0) {
    const typed = crossErrors.find((e) => e.code !== "INPUT_INVALID");
    return Response.json({
      code: typed?.code ?? "INPUT_INVALID",
      error: "输入校验失败",
      details: crossErrors.map((e) => e.message),
    }, { status: 422 });
  }

  try {
    const result = model.compute(v.data);
    // 附加：modelVersion（不改动 result 字节——AC-04 快照证明）
    return Response.json({ result, modelVersion: model.version ?? null });
  } catch (e) {
    return Response.json(
      { error: "计算失败", message: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
