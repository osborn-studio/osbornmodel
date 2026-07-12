import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { safeReturnTo } from "@/lib/access/safe-redirect";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// 复用为「邮箱验证」与「密码找回」两种 code 兑换入口。
// 新增：验证后仍为非活跃(pending/…)的用户被送往 /pending，而非放入应用内部页面。
// 例外：找回流程(from=/reset)是恢复会话的目的地，不做 pending 改写。
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safeReturnTo(request.nextUrl.searchParams.get("from"));
  const supabase = await supabaseServer();
  if (code) {
    await supabase.auth.exchangeCodeForSession(code);
  }

  // 找回流程直达 /reset（恢复会话页），不受生命周期改写影响。
  if (!next.startsWith("/reset")) {
    const { data } = await supabase.auth.getUser();
    const user = data?.user;
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("status")
        .eq("id", user.id)
        .single();
      const status = profile?.status;
      // 缺失/非活跃 → /pending（绝不放入应用）。
      if (status !== "active") {
        return NextResponse.redirect(new URL("/pending", request.url));
      }
    }
  }

  return NextResponse.redirect(new URL(next, request.url));
}
