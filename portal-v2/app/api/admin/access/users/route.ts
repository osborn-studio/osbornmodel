import { NextRequest } from "next/server";
import { guardAccessManage, adminErrorResponse } from "../_lib";
import { listUsers } from "@/lib/access/policy-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/access/users — 列出所有用户（id/status/role/tier/created_at）。admin-only。
export async function GET(request: NextRequest | Request) {
  const g = await guardAccessManage(request);
  if (g instanceof Response) return g;
  try {
    const users = await listUsers();
    return Response.json({ users, correlationId: g.correlationId });
  } catch (e) {
    return adminErrorResponse(e, g.correlationId);
  }
}
