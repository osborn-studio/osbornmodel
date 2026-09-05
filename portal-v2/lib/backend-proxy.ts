import { researchBackendOrigin } from "./backend-origin";

/**
 * portal → research-backend 服务端代理。
 * 浏览器永不直连后端：本模块只在服务端（edge 路由函数）运行，
 * 负责注入 BACKEND_API_KEY 并透传响应。
 */
export async function proxyBackend(
  path: string,
  init?: { method?: string; body?: string; headers?: Record<string, string>; timeoutMs?: number },
): Promise<Response> {
  const privateHeaders = { "Cache-Control": "private, no-store" };
  let base: string;
  try { base = researchBackendOrigin(); } catch {
    return Response.json({ code: "BACKEND_CONFIGURATION_INVALID", error: "云端研究服务配置异常，请联系管理员" }, { status: 503, headers: privateHeaders });
  }
  const key = process.env.BACKEND_API_KEY;
  if (!key) return Response.json({ error: "研究后端未配置" }, { status: 503, headers: privateHeaders });

  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, "")}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        ...init?.headers,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: init?.body,
      // Never follow a redirect carrying the backend credential or user payload.
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(init?.timeoutMs ?? 15_000),
    });
  } catch (error) {
    const timeout = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    return Response.json({ code: timeout ? "BACKEND_TIMEOUT" : "BACKEND_UNREACHABLE", error: timeout ? "云端处理超时，请稍后重试" : "研究后端不可达" }, { status: timeout ? 504 : 502, headers: privateHeaders });
  }
  return new Response(res.body, {
    status: res.status,
    headers: {
      "Content-Type": res.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}

export function backendActorHeaders(user: { id: string; role: string | null }): Record<string, string> {
  return { "x-osborn-actor-id": user.id, "x-osborn-actor-role": user.role ?? "user" };
}
