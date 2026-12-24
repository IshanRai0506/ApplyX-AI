import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv, ratelimitInstances, mockLimitFn } = vi.hoisted(() => ({
  mockEnv: {
    UPSTASH_REDIS_REST_URL: "https://mock-redis.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "mock-token-value",
  },
  ratelimitInstances: [] as Array<{ prefix: string; window: unknown }>,
  mockLimitFn: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  getEnv: () => mockEnv,
}));

vi.mock("@upstash/redis", () => ({
  Redis: class MockRedis {
    constructor(public config: unknown) {}
  },
}));

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class MockRatelimit {
    static slidingWindow(requests: number, window: string) {
      return { requests, window };
    }
    constructor(opts: { prefix: string; limiter: unknown }) {
      ratelimitInstances.push({ prefix: opts.prefix, window: opts.limiter });
    }
    limit(id: string) {
      return mockLimitFn(id);
    }
  },
}));

import { checkRateLimit, resetMemoryRateLimiter } from "@/lib/rate-limit";

describe("Upstash Redis rate limiter caching & fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMemoryRateLimiter();
    ratelimitInstances.length = 0;
  });

  it("creates separate Upstash Ratelimit instances per (requests, windowSeconds) bucket", async () => {
    mockLimitFn.mockResolvedValue({
      success: true,
      limit: 60,
      remaining: 59,
      reset: Date.now() + 60_000,
    });

    await checkRateLimit("route-a:user-1", { requests: 60, windowSeconds: 60 });
    await checkRateLimit("route-b:user-1", { requests: 5, windowSeconds: 60 });
    await checkRateLimit("route-a:user-2", { requests: 60, windowSeconds: 60 });

    // Exactly 2 distinct instances (60/60s reused, 5/60s created separately)
    expect(ratelimitInstances).toHaveLength(2);
    expect(ratelimitInstances[0]).toEqual({
      prefix: "applyx_rl_60_60",
      window: { requests: 60, window: "60 s" },
    });
    expect(ratelimitInstances[1]).toEqual({
      prefix: "applyx_rl_5_60",
      window: { requests: 5, window: "60 s" },
    });
  });

  it("falls back to bounded in-memory rate limiting when Upstash throws", async () => {
    mockLimitFn.mockRejectedValue(new Error("Redis unavailable"));

    const r1 = await checkRateLimit("fallback-key", { requests: 2, windowSeconds: 60 });
    const r2 = await checkRateLimit("fallback-key", { requests: 2, windowSeconds: 60 });
    const r3 = await checkRateLimit("fallback-key", { requests: 2, windowSeconds: 60 });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
  });
});
