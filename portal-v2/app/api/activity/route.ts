import { NextRequest } from "next/server";
import { normalizePageView } from "@/lib/activity";
import { recordUsageEvent } from "@/lib/activity-server";
import { accessErrorResponse, requireUser } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    const response = accessErrorResponse(error);
    if (response) return response;
    throw error;
  }

  const body = await request.json().catch(() => null);
  try {
    const event = normalizePageView(String(body?.route ?? ""));
    await recordUsageEvent(user.id, event);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_ACTIVITY_ROUTE") {
      return Response.json({ error: "活动路径无效", code: "INVALID_ACTIVITY_ROUTE" }, { status: 400 });
    }
    return Response.json({ error: "活动记录暂不可用", code: "ACTIVITY_UNAVAILABLE" }, { status: 503 });
  }
}
