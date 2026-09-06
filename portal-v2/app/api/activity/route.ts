import { NextRequest } from "next/server";
import { normalizePageView, normalizeFinanceLabPageView } from "@/lib/activity";
import { recordUsageEvent } from "@/lib/activity-server";
import { accessErrorResponse, requireUser, assertEntitled } from "@/lib/auth-server";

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
    const skillView = body !== null && typeof body === 'object' && Object.hasOwn(body, 'skillId');
    if (skillView && Object.keys(body).some(key => key !== 'route' && key !== 'skillId')) throw new Error('INVALID_ACTIVITY_ROUTE');
    const event = skillView ? normalizeFinanceLabPageView(body.route, body.skillId) : normalizePageView(String(body?.route ?? ""));
    if (skillView) await assertEntitled('skill', event.resource_id);
    await recordUsageEvent(user.id, event);
    return new Response(null, { status: 204 });
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    if (error instanceof Error && error.message === "INVALID_ACTIVITY_ROUTE") {
      return Response.json({ error: "活动路径无效", code: "INVALID_ACTIVITY_ROUTE" }, { status: 400 });
    }
    return Response.json({ error: "活动记录暂不可用", code: "ACTIVITY_UNAVAILABLE" }, { status: 503 });
  }
}
