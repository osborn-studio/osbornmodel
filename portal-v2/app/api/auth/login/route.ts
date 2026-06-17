import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { checkPassword, createToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth";

export const runtime = "edge";
export const dynamic = "force-dynamic";

// 健壮地从请求体取 password：先读原始文本，再依次按 JSON / 表单解析。
async function readPassword(request: NextRequest): Promise<string> {
  let raw = "";
  try {
    raw = await request.text();
  } catch {
    raw = "";
  }
  if (!raw) return "";
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object") {
      return String((obj as Record<string, unknown>).password ?? "");
    }
  } catch {
    /* fall through to form parse */
  }
  try {
    const params = new URLSearchParams(raw);
    if (params.has("password")) return params.get("password") ?? "";
  } catch {
    /* ignore */
  }
  return "";
}

export async function POST(request: NextRequest) {
  const password = await readPassword(request);
  const user = checkPassword(password);
  if (!user) {
    return Response.json({ error: "口令错误" }, { status: 401 });
  }
  const token = await createToken(user);
  const c = await cookies();
  c.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return Response.json({ ok: true, user });
}
