import { supabaseServer } from "@/lib/supabase/server";
export const runtime = "edge";
export const dynamic = "force-dynamic";
export async function POST() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  return Response.json({ ok: true });
}
