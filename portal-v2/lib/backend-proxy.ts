/**
 * portal → research-backend 服务端代理。
 * 浏览器永不直连后端：本模块只在服务端（edge 路由函数）运行，
 * 负责注入 BACKEND_API_KEY 并透传响应。
 */
export async function proxyBackend(
  path: string,
  init?: { method?: string; body?: string; headers?: Record<string, string> },
): Promise<Response> {
  const base = process.env.RESEARCH_BACKEND_URL;
  const key = process.env.BACKEND_API_KEY;
  if (!base || !key) return Response.json({ error: "研究后端未配置" }, { status: 503 });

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
    });
  } catch {
    return Response.json({ error: "研究后端不可达" }, { status: 502 });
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
