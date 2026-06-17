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

export interface Credential { label: string; password: string }

function labelFor(i: number): string {
  if (i < 26) return `用户${String.fromCharCode(65 + i)}`; // 用户A / 用户B / …
  return `用户${i + 1}`; // 超过 26 个回落到 用户27、用户28…
}

function credentials(): Credential[] {
  const list: Credential[] = [];
  const raw = process.env.APP_PASSWORDS;
  if (raw) {
    raw.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).forEach((pw) => {
      if (!list.some((c) => c.password === pw)) list.push({ label: labelFor(list.length), password: pw });
    });
  }
  const single = process.env.APP_PASSWORD;
  if (single && !list.some((c) => c.password === single)) list.push({ label: labelFor(list.length), password: single });
  if (list.length) return list;
  if (IS_PROD) throw new Error("APP_PASSWORDS/APP_PASSWORD 未设置：生产环境必须配置访问口令。");
  return [{ label: labelFor(0), password: "demo1234" }];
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

export async function createToken(user: string): Promise<string> {
  const payload = JSON.stringify({ exp: Date.now() + TTL_SECONDS * 1000, u: user });
  const body = b64urlEncodeStr(payload);
  const sig = await hmac(body);
  return `${body}.${sig}`;
}

function decodeBody(body: string): Record<string, unknown> | null {
  try {
    return JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
      ),
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function verifyToken(token: string | undefined | null): Promise<boolean> {
  if (!token) return false;
  const [body, sig] = token.split(".");
  if (!body || !sig) return false;
  const expected = await hmac(body);
  if (sig !== expected) return false;
  const j = decodeBody(body);
  return !!j && typeof j.exp === "number" && j.exp > Date.now();
}

/** 从 token 取用户标签（仅解析，不验签；调用方应先 verifyToken）。 */
export function userFromToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const body = token.split(".")[0];
  const j = body ? decodeBody(body) : null;
  return j && typeof j.u === "string" ? j.u : null;
}

/** 校验口令：命中返回该凭据的标签（如 用户A），未命中返回 null。 */
export function checkPassword(input: string): string | null {
  if (typeof input !== "string" || input.length === 0) return null;
  const hit = credentials().find((c) => c.password === input);
  return hit ? hit.label : null;
}

export const SESSION_TTL_SECONDS = TTL_SECONDS;
