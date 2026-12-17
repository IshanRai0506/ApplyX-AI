import { describe, expect, it } from "vitest";
import { isSafeHttpUrl, sanitizeRedirectPath } from "@/lib/utils";
import { checkRateLimit, resetMemoryRateLimiter } from "@/lib/rate-limit";
import { withUserDb } from "@/lib/prisma";
import { getAuthCallbackUrl, getCanonicalAppUrl } from "@/lib/url";

describe("Security controls", () => {
  it("prevents open redirect attacks via sanitizeRedirectPath", () => {
    expect(sanitizeRedirectPath("/dashboard")).toBe("/dashboard");
    expect(sanitizeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.com/phish")).toBe("/dashboard");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/dashboard");
  });

  it("rejects unsafe URL protocols in isSafeHttpUrl", () => {
    expect(isSafeHttpUrl("https://applyx.ai")).toBe(true);
    expect(isSafeHttpUrl("http://localhost:3000")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
  });

  it("enforces rate limiting after configured request threshold", async () => {
    resetMemoryRateLimiter();
    const id = "test-user-rl";
    const r1 = await checkRateLimit(id, { requests: 2, windowSeconds: 60, forceMemory: true });
    const r2 = await checkRateLimit(id, { requests: 2, windowSeconds: 60, forceMemory: true });
    const r3 = await checkRateLimit(id, { requests: 2, windowSeconds: 60, forceMemory: true });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
  });

  it("rejects non-UUID userId in withUserDb to prevent SQL context injection", async () => {
    await expect(
      withUserDb("not-a-uuid'; DROP TABLE profiles;--", async () => true)
    ).rejects.toThrow();
  });

  it("uses NEXT_PUBLIC_APP_URL for canonical auth callbacks and blocks protocol-relative next paths", () => {
    const prev = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://apply-x-ai.vercel.app/";
    expect(getCanonicalAppUrl()).toBe("https://apply-x-ai.vercel.app");
    expect(getAuthCallbackUrl("/onboarding")).toBe(
      "https://apply-x-ai.vercel.app/api/auth/callback?next=%2Fonboarding"
    );
    expect(getAuthCallbackUrl("//evil.com")).toBe(
      "https://apply-x-ai.vercel.app/api/auth/callback?next=%2Fdashboard"
    );
    if (prev !== undefined) process.env.NEXT_PUBLIC_APP_URL = prev;
    else delete process.env.NEXT_PUBLIC_APP_URL;
  });
});
