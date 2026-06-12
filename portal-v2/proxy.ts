import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";

// 全站拦截器（Next.js 16 约定文件名 proxy.ts；EdgeOne Pages 的 OpenNext 适配器只识别此名）。
//
// 注意：本中间件只做「cookie 是否存在」的粗粒度门禁，不在此校验 HMAC 签名。
// 原因：EdgeOne 不向中间件边缘函数注入运行时环境变量（读不到 AUTH_SECRET）。
// 真正的签名校验在 SSR 页面与 API 路由里完成（见 lib/auth-server.ts）——它们能读到密钥，
// 会拒绝任何伪造/无效会话。中间件这一层仅用于无 cookie 时的快速重定向/401。
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg).*)"],
};

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // 放行登录页与鉴权接口
  if (pathname === "/login" || pathname.startsWith("/api/auth/")) {
    return NextResponse.next();
  }

  const hasCookie = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  if (hasCookie) return NextResponse.next();

  // 无会话 cookie：API 返回 401，页面重定向到 /login
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "未授权，请先登录" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("from", pathname);
  return NextResponse.redirect(url);
}
