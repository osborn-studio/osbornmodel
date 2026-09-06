import { NextRequest, NextResponse, type NextFetchEvent } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { readSupabaseEnv } from "@/lib/supabase/env";
import { decideGate, isPublicPath, lifecycleMessage, type LifecycleStatus } from "@/lib/access/gate";
import { classifyFeatureRequest, recordUsageEventWith } from "@/lib/activity";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg).*)"],
};

// 全站拦截器：刷新 Supabase 会话 cookie（@supabase/ssr 约定），再按 decideGate 决策。
export async function proxy(req: NextRequest, event: NextFetchEvent) {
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
  const user = data?.user;
  const hasSession = Boolean(user);

  // 生命周期状态：仅在有会话且目标非公共路径时才查询（兑现"省一次查询"，cross-review N1）。
  // RA-1 拥有 profiles.status 列与 pending 触发器；RA-2 只读，不改 resolveUserWith。
  let status: LifecycleStatus | null | undefined = undefined;
  if (hasSession && user && !isPublicPath(req.nextUrl.pathname)) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("status")
      .eq("id", user.id)
      .single();
    status = (profile?.status as LifecycleStatus | undefined) ?? null;
  }

  const decision = decideGate(req.nextUrl.pathname, { hasSession, status });
  if (decision.action === "pass") {
    const activity = user ? classifyFeatureRequest(req.method, req.nextUrl.pathname, req.nextUrl.searchParams) : null;
    if (activity && user) {
      event.waitUntil(recordUsageEventWith(supabase, user.id, activity).catch(() => {}));
    }
    return res;
  }
  if (decision.action === "unauthorized") {
    return NextResponse.json({ error: "未授权，请先登录", code: "UNAUTHENTICATED" }, { status: 401 });
  }
  if (decision.action === "blocked_lifecycle") {
    if (decision.kind === "api") {
      // 唯一真源 lifecycleMessage（S1）——语义与「权限不足(entitlement 403)」严格区分，不含升级/权限文案。
      return NextResponse.json(
        { error: lifecycleMessage(decision.code), code: decision.code },
        { status: 403 },
      );
    }
    const pendingUrl = req.nextUrl.clone();
    pendingUrl.pathname = "/pending";
    pendingUrl.search = "";
    return NextResponse.redirect(pendingUrl);
  }
  // redirect（→ /login 带 from）
  const to = req.nextUrl.clone();
  to.pathname = decision.to;
  to.searchParams.set("from", decision.from);
  return NextResponse.redirect(to);
}
