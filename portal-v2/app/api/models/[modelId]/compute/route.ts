import { NextRequest } from "next/server";
import { getModel } from "@/lib/engine/registry";
import { validateInputsIncludingTextFields } from "@/lib/engine/text-fields";
import { crossValidateModel } from "@/lib/engine/cross-field";
import { assertModelAccess, accessErrorResponse } from "@/lib/auth-server";
import { executeDurableRun, type SkillRunMetadata } from "@/lib/runs/service";
import { consumeRunRateLimit, serverRunStore } from "@/lib/runs/server";
import { modelSkillMetadata } from "@/lib/runs/model-skill";
import {
  correlationId,
  privateHeaders,
  runErrorResponse,
  runPersistenceEnabled,
  runRateLimitUnavailableResponse,
} from "@/lib/runs/http";
import { getActiveRelease } from "@/lib/engine/versions";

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
  let user: Awaited<ReturnType<typeof assertModelAccess>>;
  try {
    user = await assertModelAccess(modelId);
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

  // WP-27 final（Blocker 6）：legacy envelope 兼容——平铺 body 中受支持的
  // envelope key（幂等键 / 数据快照 / skill 运行元数据字段，与 durable 路由
  // /runs 的 payload 语义一致，即 SkillRunMetadata 已支持的全部 key）在未知
  // key 检查与校验之前剥离；未知 key 拒绝只针对模型真实输入字段。
  // payload.inputs 存在时校验该对象本身（envelope key 不允许出现在嵌套 inputs 内）。
  const ENVELOPE_KEYS = new Set([
    "idempotencyKey",
    "dataSnapshots",
    "context",
    "parentRunId",
    "skillId",
    "runtimeKind",
    "versionTuple",
    "workflowRevision",
    "checks",
    "warnings",
    "sourceReferences",
  ]);
  const nestedInputs = payload.inputs;
  const inputs: Record<string, unknown> = nestedInputs !== undefined
    ? (nestedInputs as Record<string, unknown>)
    : Object.fromEntries(Object.entries(payload).filter(([key]) => !ENVELOPE_KEYS.has(key)));

  // WP-27 复审修复（fail-closed 边界）：legacy 路径与 durable prepareRun 同一
  // 未知 key 拒绝——已知字段集合之外的任何 key（含跨模型数据）在进入模型
  // compute 之前即被 422 拒绝，不透传、不静默忽略。
  if (!inputs || typeof inputs !== "object" || Array.isArray(inputs)) {
    return Response.json({ code: "INPUT_INVALID", error: "输入校验失败", details: ["inputs: 必须是对象"] }, { status: 422 });
  }
  const knownKeys = new Set(model.inputs.map((f) => f.key));
  const unknownKeys = Object.keys(inputs as Record<string, unknown>).filter((key) => !knownKeys.has(key));
  if (unknownKeys.length > 0) {
    return Response.json({
      code: "INPUT_INVALID",
      error: "输入校验失败",
      details: unknownKeys.map((key) => `${key}: 未知字段`),
    }, { status: 422 });
  }

  // Rollout-off preserves the exact legacy response/result bytes. WP-27 final
  //（Blocker 1）：仅当持久化开关开启 **且** registry 存在与 model.version 匹配的
  // 活动发布行时才升级 durable（与 prepareRun 的 preflight 同一判据）。无发布行
  // 的预发布模型（cxmt）即使全局开关打开也走已验证的非 durable 计算路径成功返回。
  const activeRelease = getActiveRelease(modelId);
  const durableEligible = runPersistenceEnabled()
    && activeRelease !== undefined
    && model.version === activeRelease.version;
  if (durableEligible) {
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
    // inputs 已在上方剥离全部 envelope key（或即 payload.inputs 本身）。
    const durableInputs = inputs;
    try {
      // WP-23 复审修复：与 /runs 路由同一 skill 身份组装（含默认 context 与
      // 完整版本元组 sourceModelVersion），legacy 客户端提交同样持久化审计上下文。
      const skill: SkillRunMetadata | undefined = modelSkillMetadata(model, payload);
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

  const v = validateInputsIncludingTextFields(model, inputs);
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
    // WP-27 复审修复：CXMT 约束/适配器校验错误是调用方输入问题 → 422（typed
    // code 透传首个违规），不是 500；其它错误面保持原有 500 语义。
    const violationError = asTypedValidationError(e);
    if (violationError) {
      return Response.json({
        code: violationError.errors[0].code,
        error: "输入校验失败",
        details: violationError.errors.map((err) => `${err.path}: ${err.message}`),
      }, { status: 422 });
    }
    return Response.json(
      { error: "计算失败", message: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

interface TypedInputViolations {
  errors: { code: string; path: string; message: string }[];
}

function asTypedValidationError(e: unknown): TypedInputViolations | null {
  if (!(e instanceof Error) || !("errors" in e) || !Array.isArray((e as TypedInputViolations).errors)) return null;
  const errors = (e as TypedInputViolations).errors;
  if (errors.length === 0) return null;
  return errors.every((err) => typeof err?.code === "string" && typeof err?.path === "string" && typeof err?.message === "string")
    ? { errors }
    : null;
}
