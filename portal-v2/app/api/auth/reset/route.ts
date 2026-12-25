import { NextRequest } from "next/server";
import { isAcceptableNewPassword } from "@/lib/access/password-policy";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// 密码重置：需要「找回会话」（由 /auth/callback 用 recovery code 兑换）。
// 无有效恢复会话 → EXPIRED_RECOVERY（链接过期/无效）；非法请求 → 400；服务不可用 → 503。
export async function POST(request: NextRequest) {
  let password = "";
  try {
    const body = await request.json();
    password = String(body?.password ?? "");
  } catch {
    /* ignore */
  }

  if (!isAcceptableNewPassword(password)) {
    return Response.json({ error: "密码长度不足", code: "INVALID_REQUEST" }, { status: 400 });
  }

  try {
    const supabase = await supabaseServer();
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) {
      if (typeof (error as { status?: number }).status === "number" && (error as { status: number }).status >= 500) {
        return Response.json(
          { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
          { status: 503 },
        );
      }
      // 无恢复会话 / 过期链接 → 统一为 EXPIRED_RECOVERY。
      return Response.json(
        { error: "重置链接已失效，请重新发起找回", code: "EXPIRED_RECOVERY" },
        { status: 401 },
      );
    }
    if (!data?.user) {
      return Response.json(
        { error: "重置链接已失效，请重新发起找回", code: "EXPIRED_RECOVERY" },
        { status: 401 },
      );
    }
  } catch {
    return Response.json(
      { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
      { status: 503 },
    );
  }

  return Response.json({ ok: true }, { status: 200 });
}
