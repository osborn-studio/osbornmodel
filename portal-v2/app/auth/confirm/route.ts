import { NextRequest, NextResponse } from "next/server";
import { safeReturnTo } from "@/lib/access/safe-redirect";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const INVITE_TOKEN_HASH = /^[A-Za-z0-9_-]{40,128}$/;

function invalidInvite(request: NextRequest) {
  return NextResponse.redirect(new URL("/login?invite=invalid", request.url));
}

// Admin-generated invite links carry a token hash rather than a PKCE code.
// Verify it on the server so the resulting session is written to httpOnly
// cookies before the member enters the application.
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash") ?? "";
  const type = request.nextUrl.searchParams.get("type");
  const next = safeReturnTo(request.nextUrl.searchParams.get("next"), "/account");

  if (type !== "invite" || !INVITE_TOKEN_HASH.test(tokenHash)) {
    return invalidInvite(request);
  }

  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "invite" });
    if (error) return invalidInvite(request);

    const { data } = await supabase.auth.getUser();
    if (!data?.user) return invalidInvite(request);

    const { data: profile } = await supabase
      .from("profiles")
      .select("status")
      .eq("id", data.user.id)
      .single();
    if (profile?.status !== "active") {
      return NextResponse.redirect(new URL("/pending", request.url));
    }

    return NextResponse.redirect(new URL(next, request.url));
  } catch {
    return invalidInvite(request);
  }
}
