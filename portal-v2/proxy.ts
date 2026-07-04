import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { readSupabaseEnv } from "@/lib/supabase/env";
import { decideGate } from "@/lib/access/gate";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg).*)"],
};

// 全站拦截器：刷新 Supabase 会话 cookie（@supabase/ssr 约定），再按 decideGate 决策。
export async function proxy(req: NextRequest) {
  const res = NextResponse.next({ request: req });
  const { url, anonKey } = readSupabaseEnv({
    SUPABASE_URL: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const { data } = await supabase.auth.getUser(); // 同时刷新会话
  const hasSession = Boolean(data?.user);

  const decision = decideGate(req.nextUrl.pathname, hasSession);
  if (decision.action === "pass") return res;
  if (decision.action === "unauthorized") return NextResponse.json({ error: "未授权，请先登录" }, { status: 401 });
  const to = req.nextUrl.clone();
  to.pathname = decision.to;
  to.searchParams.set("from", decision.from);
  return NextResponse.redirect(to);
}
