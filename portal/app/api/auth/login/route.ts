import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { checkPassword, createToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const password = body && typeof body === "object" ? String((body as Record<string, unknown>).password ?? "") : "";
  if (!checkPassword(password)) {
    return Response.json({ error: "口令错误" }, { status: 401 });
  }
  const token = await createToken();
  const c = await cookies();
  c.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return Response.json({ ok: true });
}
