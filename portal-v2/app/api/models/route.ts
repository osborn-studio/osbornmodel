import { listModels } from "@/lib/engine/registry";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const models = listModels().map((m) => ({
    id: m.id,
    name: m.name,
    currency: m.currency,
    description: m.description,
    inputCount: m.inputs.length,
  }));
  return Response.json({ models });
}
