import { NextRequest } from "next/server";
import { guardAccessManage, adminErrorResponse, readJson, invalidRequest } from "../_lib";
import { approveRegistration } from "@/lib/access/policy-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/access/approve  body: { userId }  — 批准注册（status→active）。admin-only、typed。
export async function POST(request: NextRequest | Request) {
  const g = await guardAccessManage(request);
  if (g instanceof Response) return g;
  const body = await readJson(request);
  const userId = String(body?.userId ?? "");
  if (!userId) return invalidRequest(g.correlationId, "缺少 userId");
  try {
    const auditEventId = await approveRegistration(userId, g.actor, g.correlationId);
    return Response.json({ ok: true, auditEventId, correlationId: g.correlationId });
  } catch (e) {
    return adminErrorResponse(e, g.correlationId);
  }
}
