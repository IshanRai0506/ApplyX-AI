import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mockRequireApiUser = vi.hoisted(() => vi.fn());
const mockCheckRateLimit = vi.hoisted(() => vi.fn());
const mockRunWorldwideDiscovery = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
}));

vi.mock("@/services/discovery/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/discovery/engine")>();
  return {
    ...actual,
    runWorldwideDiscovery: mockRunWorldwideDiscovery,
  };
});

import { maxDuration, POST } from "@/app/api/discovery/refresh/route";
import { DiscoveryAlreadyRunningError } from "@/services/discovery/engine";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";

describe("Stage 7F-E5B — /api/discovery/refresh runtime budget and contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: { id: TEST_USER_ID } });
    mockCheckRateLimit.mockResolvedValue({ allowed: true });
  });

  it("exports maxDuration=120 for manual discovery refresh", () => {
    expect(maxDuration).toBe(120);
  });

  it("returns 401 when unauthenticated without checking rate limit or starting discovery", async () => {
    mockRequireApiUser.mockResolvedValueOnce({
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await POST();
    expect(res.status).toBe(401);
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockRunWorldwideDiscovery).not.toHaveBeenCalled();
  });

  it("returns 429 when rate limited without starting discovery", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: false });

    const res = await POST();
    expect(res.status).toBe(429);
    expect(mockRunWorldwideDiscovery).not.toHaveBeenCalled();
  });

  it("passes triggeredBy=MANUAL, targetUserId, and maxDurationMs=75_000 without forwarding signal", async () => {
    const summary = {
      runId: "run-manual-1",
      status: "COMPLETED",
      sourcesQueried: 8,
      jobsFound: 5,
      newJobs: 2,
      expiredRemoved: 0,
      matchesCreated: 5,
      sourceStatuses: {},
    };
    mockRunWorldwideDiscovery.mockResolvedValueOnce(summary);

    const res = await POST();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ summary });

    expect(mockRunWorldwideDiscovery).toHaveBeenCalledTimes(1);
    const callArgs = mockRunWorldwideDiscovery.mock.calls[0]?.[0];
    expect(callArgs).toEqual({
      triggeredBy: "MANUAL",
      targetUserId: TEST_USER_ID,
      maxDurationMs: 75_000,
    });
    expect("signal" in callArgs).toBe(false);
  });

  it("preserves existing 200 { summary } response shape for FAILED summary", async () => {
    const summary = {
      runId: "run-manual-failed",
      status: "FAILED",
      sourcesQueried: 8,
      jobsFound: 0,
      newJobs: 0,
      expiredRemoved: 0,
      matchesCreated: 0,
      sourceStatuses: {},
    };
    mockRunWorldwideDiscovery.mockResolvedValueOnce(summary);

    const res = await POST();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ summary });
  });

  it("returns 409 on DiscoveryAlreadyRunningError", async () => {
    mockRunWorldwideDiscovery.mockRejectedValueOnce(new DiscoveryAlreadyRunningError());

    const res = await POST();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      ok: false,
      error: "A discovery run is already in progress.",
    });
  });

  it("returns sanitized 500 without leaking raw exception details", async () => {
    mockRunWorldwideDiscovery.mockRejectedValueOnce(
      new Error("postgresql://user:secret@host/db failed")
    );

    const res = await POST();
    expect(res.status).toBe(500);
    const raw = await res.text();
    expect(JSON.parse(raw)).toEqual({
      ok: false,
      error: "Worldwide job discovery failed.",
    });
    expect(raw).not.toContain("secret");
    expect(raw).not.toContain("postgresql://");
  });
});
