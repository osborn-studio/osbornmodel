import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// 最小密码长度（与 Supabase 默认 6 位对齐；request-shape 校验，与账号是否存在无关）。
const MIN_PASSWORD = 6;
// 内测默认密码（owner 决策 2026-07-12）：注册时密码留空即用之；登录后经 /reset 自改。
const DEFAULT_PASSWORD = "12345678";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// 审批门控注册：签发 signUp 并触发邮件验证。响应对「已存在邮箱 vs 新邮箱」必须字节一致，
// 杜绝账号枚举——任何来自 Supabase 的「已注册/枚举相关」错误都被吞并为同一中性成功响应；
// 仅「请求本身非法(400)」与「认证服务不可用(503)」是与账号存在性无关的独立形状。
export async function POST(request: NextRequest) {
  let email = "";
  let password = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? "").trim();
    password = String(body?.password ?? "");
  } catch {
    /* ignore */
  }

  if (!password) password = DEFAULT_PASSWORD;
  if (!EMAIL_RE.test(email) || password.length < MIN_PASSWORD) {
    return Response.json(
      { error: "邮箱或密码格式不正确", code: "INVALID_REQUEST" },
      { status: 400 },
    );
  }

  const origin = new URL(request.url).origin;
  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${origin}/auth/callback?from=/pending` },
    });
    // 5xx（服务端/网络类）→ 503；其余错误（含「已注册」等枚举相关）一律吞并为中性成功。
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

  // 中性成功：对已存在/新邮箱字节一致。
  return Response.json({ ok: true, message: "如果该邮箱可用，我们已发送验证邮件，请查收。" }, { status: 200 });
}
