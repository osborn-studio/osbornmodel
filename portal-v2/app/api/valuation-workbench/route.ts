import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { computeValuation } from "@/lib/valuation-workbench/engine";
import { parseValuationRequest } from "@/lib/valuation-workbench/request";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  try {
    await assertEntitled("model", "dcf");
  } catch (error) {
    const response = accessErrorResponse(error);
    if (response) return response;
    throw error;
  }

  try {
    const payload = parseValuationRequest(await request.json());
    return Response.json({ result: computeValuation(payload.profile, payload.inputs) }, { headers: HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "输入无效";
    return Response.json({ error: "估值计算失败", details: message }, { status: 422, headers: HEADERS });
  }
}
