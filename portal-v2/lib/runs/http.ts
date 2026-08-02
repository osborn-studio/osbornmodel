import { RunServiceError } from "./service";

export function correlationId(request: Request): string {
  const candidate = request.headers.get("x-correlation-id");
  return candidate && /^[A-Za-z0-9._:\-]{8,128}$/.test(candidate)
    ? candidate
    : crypto.randomUUID();
}

export function privateHeaders(id: string): HeadersInit {
  return { "cache-control": "private, no-store", "x-correlation-id": id };
}

export function runRateLimitUnavailableResponse(id: string): Response {
  return Response.json(
    {
      code: "RUN_RATE_LIMIT_UNAVAILABLE",
      error: "运行请求保护服务暂不可用",
      correlationId: id,
      retriable: true,
    },
    { status: 503, headers: privateHeaders(id) },
  );
}

export function runErrorResponse(error: unknown, id: string): Response {
  if (error instanceof RunServiceError) {
    return Response.json(
      {
        code: error.code,
        error: error.message,
        correlationId: id,
        retriable: error.retriable,
        ...(error.runId ? { runId: error.runId } : {}),
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.httpStatus, headers: privateHeaders(id) },
    );
  }
  return Response.json(
    { code: "RUN_INTERNAL_ERROR", error: "运行服务内部错误", correlationId: id, retriable: true },
    { status: 500, headers: privateHeaders(id) },
  );
}

export function runPersistenceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RUN_PERSISTENCE_ENABLED === "true";
}

export function runHistoryEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RUN_HISTORY_ENABLED === "true";
}

export function runReplayEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RUN_REPLAY_ENABLED === "true";
}
