import type { NextRequest } from "next/server";

export const AI_CONSENT_COOKIE = "applyx_ai_consent";
export const AI_CONSENT_POLICY_VERSION = "2026-12-01";

export interface AiConsentRecord {
  userId?: string;
  granted: boolean;
  policyVersion: string;
  updatedAt: string | null;
}

export interface AiConsentState {
  granted: boolean;
  declined: boolean;
  policyVersion: string;
  updatedAt: string | null;
  needsPrompt: boolean;
}

export interface ConsentAwareUser {
  id: string;
  user_metadata?: Record<string, unknown> | null;
}

function parseConsentCookie(
  rawValue: string | undefined,
  expectedUserId?: string
): AiConsentRecord | null {
  if (!rawValue) return null;
  // Backwards-compatible legacy token check only when no user-scoped metadata exists
  if (rawValue === "granted") {
    return expectedUserId
      ? null
      : { granted: true, policyVersion: AI_CONSENT_POLICY_VERSION, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(rawValue) as Partial<AiConsentRecord>;
    if (typeof parsed.granted !== "boolean" || typeof parsed.policyVersion !== "string") {
      return null;
    }
    if (expectedUserId && parsed.userId !== expectedUserId) {
      return null;
    }
    return {
      userId: parsed.userId,
      granted: parsed.granted,
      policyVersion: parsed.policyVersion,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return null;
  }
}

export function getUserAiConsentState(
  request: NextRequest,
  user: ConsentAwareUser
): AiConsentState {
  const metaConsent = user.user_metadata?.aiConsent as Partial<AiConsentRecord> | undefined;

  if (
    metaConsent &&
    typeof metaConsent.granted === "boolean" &&
    metaConsent.policyVersion === AI_CONSENT_POLICY_VERSION
  ) {
    return {
      granted: metaConsent.granted,
      declined: !metaConsent.granted,
      policyVersion: metaConsent.policyVersion,
      updatedAt: typeof metaConsent.updatedAt === "string" ? metaConsent.updatedAt : null,
      needsPrompt: false,
    };
  }

  const cookieRecord = parseConsentCookie(
    request.cookies.get(AI_CONSENT_COOKIE)?.value,
    user.id
  );
  if (cookieRecord && cookieRecord.policyVersion === AI_CONSENT_POLICY_VERSION) {
    return {
      granted: cookieRecord.granted,
      declined: !cookieRecord.granted,
      policyVersion: cookieRecord.policyVersion,
      updatedAt: cookieRecord.updatedAt,
      needsPrompt: false,
    };
  }

  return {
    granted: false,
    declined: false,
    policyVersion: AI_CONSENT_POLICY_VERSION,
    updatedAt: null,
    needsPrompt: true,
  };
}

export function hasExternalAiConsent(
  request: NextRequest,
  explicitBodyConsent?: boolean,
  user?: ConsentAwareUser | null
): boolean {
  if (explicitBodyConsent === true) return true;
  if (explicitBodyConsent === false) return false;
  if (user) {
    return getUserAiConsentState(request, user).granted;
  }
  const cookieRecord = parseConsentCookie(request.cookies.get(AI_CONSENT_COOKIE)?.value);
  return Boolean(
    cookieRecord?.granted && cookieRecord.policyVersion === AI_CONSENT_POLICY_VERSION
  );
}
