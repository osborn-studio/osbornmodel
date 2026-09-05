import { handleBuffettCreate, handleBuffettList } from "./_handlers";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleBuffettCreate(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleBuffettList(request);
}
