import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sanitizeRedirectPath } from "@/lib/utils";
import { getCanonicalAppUrl } from "@/lib/url";
import { ensureUserProfile } from "@/lib/auth";
import { logger } from "@/lib/logger";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const baseUrl = getCanonicalAppUrl(origin);
  const code = searchParams.get("code");
  const next = sanitizeRedirectPath(searchParams.get("next"), "/dashboard");

  if (!code) {
    return NextResponse.redirect(`${baseUrl}/login?error=missing_auth_code`);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(`${baseUrl}/login?error=supabase_unconfigured`);
  }

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user || !data.user.email) {
    logger.warn("Supabase auth code exchange failed", {
      error: error?.message ?? "Missing user in exchange response",
    });
    return NextResponse.redirect(`${baseUrl}/login?error=auth_callback_failed`);
  }

  try {
    await ensureUserProfile({
      id: data.user.id,
      email: data.user.email,
      emailVerified: Boolean(data.user.email_confirmed_at),
    });
  } catch (err) {
    logger.error("Failed to ensure user profile in auth callback", {
      userId: data.user.id,
      error: err instanceof Error ? err.message : "Unknown database error",
    });
  }

  return NextResponse.redirect(`${baseUrl}${next}`);
}
