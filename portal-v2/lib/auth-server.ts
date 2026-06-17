/**
 * 服务端鉴权助手：在「拥有运行时环境变量」的执行环境（SSR 页面、路由处理函数）里
 * 完成真正的 HMAC 会话校验。
 *
 * 为何不放在中间件里：EdgeOne Pages 把运行时环境变量注入给 SSR/路由函数，但不注入给
 * OpenNext 的中间件边缘函数，导致中间件中读不到 AUTH_SECRET。因此把密码学校验下沉到
 * 路由/页面（它们能读到 AUTH_SECRET），中间件只做 cookie 存在性的粗粒度门禁。
 */
import { cookies } from "next/headers";
import { verifyToken, userFromToken, SESSION_COOKIE } from "./auth";

/** 读取会话 Cookie 并校验签名，返回是否为有效登录会话。 */
export async function isAuthenticated(): Promise<boolean> {
  const c = await cookies();
  return verifyToken(c.get(SESSION_COOKIE)?.value);
}

/** 校验签名后取出当前会话的用户标签（如 用户A）；无效会话返回 null。 */
export async function sessionUser(): Promise<string | null> {
  const c = await cookies();
  const token = c.get(SESSION_COOKIE)?.value;
  if (!(await verifyToken(token))) return null;
  return userFromToken(token);
}
