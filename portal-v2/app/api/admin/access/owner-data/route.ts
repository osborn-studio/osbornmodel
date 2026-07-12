import { NextRequest } from "next/server";
import { guardAccessManage, adminErrorResponse } from "../_lib";
import { inspectOwnerData } from "@/lib/access/policy-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/access/owner-data?userId=..&purpose=..
// admin 查阅 Owner-private 数据（registration/permissions/usage/runs）。
// 必须带 purpose；每次读取写一条审计行；owner-to-owner 被拒（policy-service 内 role 判定）。
export async function GET(request: NextRequest | Request) {
  const g = await guardAccessManage(request);
  if (g instanceof Response) return g;
  const url = new URL(request.url);
  const userId = String(url.searchParams.get("userId") ?? "");
  const purpose = String(url.searchParams.get("purpose") ?? "");
  try {
    const result = await inspectOwnerData(userId, purpose, g.actor, g.correlationId);
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return adminErrorResponse(e, g.correlationId);
  }
}
