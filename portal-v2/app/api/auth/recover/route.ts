import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// 密码找回：发送重置邮件。响应始终中性 200（无论邮箱是否存在），杜绝枚举。
// 仅非法请求(400) 与 服务不可用(503) 是与存在性无关的独立形状。
export async function POST(request: NextRequest) {
  let email = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? "").trim();
  } catch {
    /* ignore */
  }

  if (!EMAIL_RE.test(email)) {
    return Response.json({ error: "邮箱格式不正确", code: "INVALID_REQUEST" }, { status: 400 });
  }

  const origin = new URL(request.url).origin;
  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${origin}/auth/callback?from=/reset`,
    });
    if (error && typeof (error as { status?: number }).status === "number" && (error as { status: number }).status >= 500) {
      return Response.json(
        { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
        { status: 503 },
      );
    }
  } catch {
    return Response.json(
      { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
      { status: 503 },
    );
  }

  return Response.json({ ok: true, message: "如果该邮箱可用，我们已发送重置邮件，请查收。" }, { status: 200 });
}
