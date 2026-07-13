import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { autoPromoteEarlyOwner, provisionFirstLogin } from "@/lib/access/policy-service";
import { DEFAULT_PASSWORD } from "@/lib/access/feature-flags";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// 登录错误分类（RA-2）：匿名认证失败收敛为「唯一」形状 INVALID_CREDENTIALS
// （覆盖密码错误 / 邮箱不存在 / 未验证），杜绝枚举。非法请求 → 400；服务不可用 → 503。
// 生命周期拦截(ACCOUNT_PENDING/DISABLED)是「认证之后」的独立语义，由 gate/proxy 负责，不在此处。
//
// 首次登录即开户（owner 决策 2026-07-12）：认证失败且密码恰为 DEFAULT_PASSWORD 时，
// 经 policy-service 做 first-login provisioning（新邮箱=建号；从未登录过的旧号=重置+免验证；
// 登录过的账号绝不动），成功则重试一次。失败仍回落为同一形状的 INVALID_CREDENTIALS。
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
    let { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error && password === DEFAULT_PASSWORD && !isServiceError(error)) {
      let provisioned = false;
      try {
        provisioned = await provisionFirstLogin(email, DEFAULT_PASSWORD);
      } catch {
        /* provisioning 失败回落为 INVALID_CREDENTIALS */
      }
      if (provisioned) ({ data, error } = await supabase.auth.signInWithPassword({ email, password }));
    }
    if (error) {
      if (isServiceError(error)) {
        return Response.json(
          { error: "认证服务暂不可用，请稍后再试", code: "AUTH_SERVICE_UNAVAILABLE" },
          { status: 503 },
        );
      }
      return Response.json({ error: "邮箱或密码错误", code: "INVALID_CREDENTIALS" }, { status: 401 });
    }
    // 首批席位自动 Owner（owner 决策 2026-07-12）：登录成功即尝试提升；内部 fail-safe，绝不影响登录。
    if (data.user?.id) {
      try {
        await autoPromoteEarlyOwner(data.user.id);
      } catch {
        /* 提升失败不阻断登录 */
      }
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
