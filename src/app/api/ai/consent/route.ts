import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  AI_CONSENT_COOKIE,
  AI_CONSENT_POLICY_VERSION,
  getUserAiConsentState,
} from "@/lib/ai-consent";

const consentSchema = z.object({
  decision: z.enum(["ACCEPT", "DECLINE", "REVOKE"]).optional(),
  granted: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const state = getUserAiConsentState(request, auth.user);
  return NextResponse.json({
    ...state,
    currentPolicyVersion: AI_CONSENT_POLICY_VERSION,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = consentSchema.safeParse(body);
  if (
    !parsed.success ||
    (parsed.data.decision === undefined && parsed.data.granted === undefined)
  ) {
    return NextResponse.json({ error: "Invalid consent payload" }, { status: 400 });
  }

  const isGranted =
    parsed.data.decision !== undefined
      ? parsed.data.decision === "ACCEPT"
      : Boolean(parsed.data.granted);

  const updatedAt = new Date().toISOString();
  const consentRecord = {
    userId: auth.user.id,
    granted: isGranted,
    policyVersion: AI_CONSENT_POLICY_VERSION,
    updatedAt,
  };

  // Persist consent against the authenticated user in Supabase Auth metadata
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await supabase.auth
      .updateUser({
        data: {
          aiConsent: {
            granted: isGranted,
            policyVersion: AI_CONSENT_POLICY_VERSION,
            updatedAt,
          },
        },
      })
      .catch(() => {});
  }

  const response = NextResponse.json({
    granted: isGranted,
    declined: !isGranted,
    policyVersion: AI_CONSENT_POLICY_VERSION,
    updatedAt,
    needsPrompt: false,
  });

  response.cookies.set(AI_CONSENT_COOKIE, JSON.stringify(consentRecord), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });

  return response;
}
