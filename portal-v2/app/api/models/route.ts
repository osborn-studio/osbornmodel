import { listModels } from "@/lib/engine/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const models = listModels().map((m) => ({
    id: m.id,
    name: m.name,
    currency: m.currency,
    description: m.description,
    inputCount: m.inputs.length,
  }));
  return Response.json({ models });
}
