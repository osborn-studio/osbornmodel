import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// 登录错误分类（RA-2）：匿名认证失败收敛为「唯一」形状 INVALID_CREDENTIALS
// （覆盖密码错误 / 邮箱不存在 / 未验证），杜绝枚举。非法请求 → 400；服务不可用 → 503。
// 生命周期拦截(ACCOUNT_PENDING/DISABLED)是「认证之后」的独立语义，由 gate/proxy 负责，不在此处。
export async function POST(request: NextRequest) {
  let email = "";
  let password = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? "");
    password = String(body?.password ?? "");
  } catch {
    /* ignore */
  }
  if (!email || !password) {
    return Response.json({ error: "邮箱与密码必填", code: "INVALID_REQUEST" }, { status: 400 });
  }
  try {
    const supabase = await supabaseServer();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      if (isServiceError(error)) {
        return Response.json(
          { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
          { status: 503 },
        );
      }
      return Response.json({ error: "邮箱或密码错误", code: "INVALID_CREDENTIALS" }, { status: 401 });
    }
    return Response.json({ ok: true, user: data.user?.email });
  } catch {
    return Response.json(
      { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
      { status: 503 },
    );
  }
}

function isServiceError(error: unknown): boolean {
  return typeof (error as { status?: number }).status === "number" && (error as { status: number }).status >= 500;
}
