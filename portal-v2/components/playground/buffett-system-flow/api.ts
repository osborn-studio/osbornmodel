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

export async function fetchBuffettRun(runId: string): Promise<BuffettRunView & { revision: number }> {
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
  return (await response.json()) as BuffettRunView & { revision: number };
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
