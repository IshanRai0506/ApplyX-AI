import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockExchangeCodeForSession, mockEnsureUserProfile } = vi.hoisted(() => ({
  mockExchangeCodeForSession: vi.fn(),
  mockEnsureUserProfile: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: mockExchangeCodeForSession,
    },
  })),
}));

vi.mock("@/lib/auth", () => ({
  ensureUserProfile: mockEnsureUserProfile,
}));

import { GET as authCallbackGet } from "@/app/api/auth/callback/route";

describe("Auth callback route (/api/auth/callback)", () => {
  afterEach(() => {
    vi.clearAllMocks();
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it("redirects to canonical NEXT_PUBLIC_APP_URL /login?error=missing_auth_code when code is absent", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://apply-x-ai.vercel.app";
    const req = new NextRequest("http://localhost:3000/api/auth/callback");
    const res = await authCallbackGet(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://apply-x-ai.vercel.app/login?error=missing_auth_code"
    );
  });

  it("exchanges PKCE code, ensures user profile, and redirects to canonical next URL", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://apply-x-ai.vercel.app";
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: "00000000-0000-4000-8000-000000000001",
          email: "candidate@example.com",
          email_confirmed_at: "2026-12-08T10:00:00Z",
        },
      },
      error: null,
    });
    mockEnsureUserProfile.mockResolvedValueOnce({ id: "profile-1" });

    const req = new NextRequest(
      "https://apply-x-ai.vercel.app/api/auth/callback?code=pkce-123&next=/onboarding"
    );
    const res = await authCallbackGet(req);

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith("pkce-123");
    expect(mockEnsureUserProfile).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://apply-x-ai.vercel.app/onboarding");
  });

  it("redirects to /login?error=auth_callback_failed when code exchange fails", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://apply-x-ai.vercel.app";
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid code" },
    });

    const req = new NextRequest("https://apply-x-ai.vercel.app/api/auth/callback?code=bad");
    const res = await authCallbackGet(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://apply-x-ai.vercel.app/login?error=auth_callback_failed"
    );
  });
});
