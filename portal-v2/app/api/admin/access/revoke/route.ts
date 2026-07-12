import { NextRequest } from "next/server";
import { guardAccessManage, adminErrorResponse, readJson } from "../_lib";
import { revoke } from "@/lib/access/policy-service";
import type { GrantEffect } from "@/lib/access/authz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/access/revoke  body: { userId, resourceKind, resourceId, effect? }
// 撤销资源授权（默认 effect=allow）。admin-only、typed、经 validatePlan denylist。
export async function POST(request: NextRequest | Request) {
  const g = await guardAccessManage(request);
  if (g instanceof Response) return g;
  const body = await readJson(request);
  const targetUserId = String(body?.userId ?? "");
  const resourceKind = String(body?.resourceKind ?? "");
  const resourceId = String(body?.resourceId ?? "");
  const effect = (body?.effect === "deny" ? "deny" : "allow") as GrantEffect;
  if (!targetUserId || !resourceKind || !resourceId) {
    return Response.json({ error: "缺少 userId/resourceKind/resourceId", code: "INVALID_REQUEST" }, { status: 400 });
  }
  try {
    const auditEventId = await revoke({ targetUserId, resourceKind, resourceId, effect }, g.actor, g.correlationId);
    return Response.json({ ok: true, auditEventId, correlationId: g.correlationId });
  } catch (e) {
    return adminErrorResponse(e);
  }
}
