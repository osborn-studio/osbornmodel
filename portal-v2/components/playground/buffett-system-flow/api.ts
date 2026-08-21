/**
 * WP-2F：Buffett playground HTTP 客户端（浏览器端，仅消费已验收的三条 API）。
 *
 *   POST /api/workflows/buffett-system-flow/runs
 *   GET  /api/workflows/buffett-system-flow/runs/[runId]
 *   POST /api/workflows/buffett-system-flow/runs/[runId]/transitions
 *
 * 统一语义：same-origin 凭据、no-store、JSON；错误统一解析为 BuffettErrorView
 * （code/error/correlationId/retriable envelope），网络异常归为 retriable。
 */
import type { BuffettErrorView, BuffettRunView } from "./contract";

export interface BuffettCreateResponse {
  state: BuffettRunView;
  runId: string;
  revision: number;
  deduplicated: boolean;
}

export interface BuffettTransitionResponse {
  state: BuffettRunView;
  runId: string;
  revision: number;
  deduplicated: boolean;
}

/** GET /runs/[runId] 的已验收 envelope：state 为精确服务端状态视图。 */
export interface BuffettGetResponse {
  state: BuffettRunView;
  runId: string;
  revision: number;
}

/**
 * GET envelope 严格解码：fail closed —— 顶层必须是对象，且
 *   * state 为对象；
 *   * 顶层 runId 与请求 runId、state.runId 三者一致；
 *   * 顶层 revision 为安全整数且与 state.revision 逐字相等。
 * 任何不满足都抛不可自动重试的 INVALID_RESPONSE，绝不把 envelope 当 state 用。
 */
export function decodeBuffettGetResponse(requestedRunId: string, body: unknown): BuffettRunView {
  const fail = (message: string): BuffettErrorView => ({
    status: 0,
    code: "INVALID_RESPONSE",
    message,
    retriable: false,
  });
  if (body === null || typeof body !== "object") {
    throw fail("GET 响应不是 JSON 对象");
  }
  const record = body as Record<string, unknown>;
  const { state } = record;
  if (state === null || typeof state !== "object") {
    throw fail("GET 响应缺少 state 对象");
  }
  const stateRecord = state as Record<string, unknown>;
  if (typeof record.runId !== "string" || record.runId !== requestedRunId) {
    throw fail("GET 响应顶层 runId 缺失或与请求不一致");
  }
  if (stateRecord.runId !== requestedRunId) {
    throw fail("GET 响应 state.runId 与请求不一致");
  }
  if (!Number.isSafeInteger(record.revision)) {
    throw fail("GET 响应顶层 revision 不是安全整数");
  }
  if (stateRecord.revision !== record.revision) {
    throw fail("GET 响应 state.revision 与顶层 revision 不一致");
  }
  return state as BuffettRunView;
}

const JSON_HEADERS = { "content-type": "application/json" };

function requestInit(body?: unknown): RequestInit {
  return {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: JSON_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

async function parseError(response: Response): Promise<BuffettErrorView> {
  let code = "UNKNOWN";
  let message = response.statusText || "请求失败";
  let correlationId: string | undefined;
  let retriable: boolean | undefined;
  try {
    const data: unknown = await response.json();
    if (data !== null && typeof data === "object") {
      const record = data as Record<string, unknown>;
      if (typeof record.code === "string") code = record.code;
      if (typeof record.error === "string") message = record.error;
      if (typeof record.correlationId === "string") correlationId = record.correlationId;
      if (typeof record.retriable === "boolean") retriable = record.retriable;
    }
  } catch {
    // 非 JSON 错误体：保留 statusText 兜底。
  }
  return { status: response.status, code, message, correlationId, retriable };
}

export async function createBuffettRun(
  payload: Record<string, unknown>,
): Promise<BuffettCreateResponse> {
  let response: Response;
  try {
    response = await fetch("/api/workflows/buffett-system-flow/runs", requestInit(payload));
  } catch {
    throw { status: 0, code: "NETWORK_ERROR", message: "网络错误，请稍后重试", retriable: true } satisfies BuffettErrorView;
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as BuffettCreateResponse;
}

export async function fetchBuffettRun(runId: string): Promise<BuffettRunView> {
  let response: Response;
  try {
    response = await fetch(
      `/api/workflows/buffett-system-flow/runs/${encodeURIComponent(runId)}`,
      { method: "GET", credentials: "same-origin", cache: "no-store" },
    );
  } catch {
    throw { status: 0, code: "NETWORK_ERROR", message: "网络错误，请稍后重试", retriable: true } satisfies BuffettErrorView;
  }
  if (!response.ok) throw await parseError(response);
  return decodeBuffettGetResponse(runId, await response.json());
}

export async function transitionBuffettRun(
  runId: string,
  payload: Record<string, unknown>,
): Promise<BuffettTransitionResponse> {
  let response: Response;
  try {
    response = await fetch(
      `/api/workflows/buffett-system-flow/runs/${encodeURIComponent(runId)}/transitions`,
      requestInit(payload),
    );
  } catch {
    throw { status: 0, code: "NETWORK_ERROR", message: "网络错误，请稍后重试", retriable: true } satisfies BuffettErrorView;
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as BuffettTransitionResponse;
}
