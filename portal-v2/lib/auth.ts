/**
 * 轻量会话鉴权（规格 §8 一期：共享密码 + 环境变量）。
 * 用 Web Crypto 的 HMAC-SHA256 签名会话令牌，Node 路由与 Edge middleware 通用。
 */

export const SESSION_COOKIE = "rf_session";
const TTL_SECONDS = 60 * 60 * 12; // 12 小时

const IS_PROD = process.env.NODE_ENV === "production";

// 生产环境必须显式提供密钥/口令；缺失即抛错，避免退回公开默认值导致会话可伪造（Codex 审阅 · 高）。
function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (s) return s;
  if (IS_PROD) throw new Error("AUTH_SECRET 未设置：生产环境必须配置签名密钥。");
  return "insecure-dev-secret-change-me";
}

function appPassword(): string {
  const p = process.env.APP_PASSWORD;
  if (p) return p;
  if (IS_PROD) throw new Error("APP_PASSWORD 未设置：生产环境必须配置访问口令。");
  return "demo1234";
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlEncodeStr(s: string): string {
  return b64urlEncode(new TextEncoder().encode(s));
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return b64urlEncode(new Uint8Array(sig));
}

export async function createToken(): Promise<string> {
  const payload = JSON.stringify({ exp: Date.now() + TTL_SECONDS * 1000 });
  const body = b64urlEncodeStr(payload);
  const sig = await hmac(body);
  return `${body}.${sig}`;
}

export async function verifyToken(token: string | undefined | null): Promise<boolean> {
  if (!token) return false;
  const [body, sig] = token.split(".");
  if (!body || !sig) return false;
  const expected = await hmac(body);
  if (sig !== expected) return false;
  try {
    const json = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
          c.charCodeAt(0),
        ),
      ),
    );
    return typeof json.exp === "number" && json.exp > Date.now();
  } catch {
    return false;
  }
}

export function checkPassword(input: string): boolean {
  return typeof input === "string" && input.length > 0 && input === appPassword();
}

export const SESSION_TTL_SECONDS = TTL_SECONDS;
