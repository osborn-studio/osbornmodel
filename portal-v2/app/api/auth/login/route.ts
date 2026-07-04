import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let email = "", password = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? ""); password = String(body?.password ?? "");
  } catch { /* ignore */ }
  if (!email || !password) return Response.json({ error: "邮箱与密码必填" }, { status: 400 });
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return Response.json({ error: "登录失败：" + error.message }, { status: 401 });
  return Response.json({ ok: true, user: data.user?.email });
}
