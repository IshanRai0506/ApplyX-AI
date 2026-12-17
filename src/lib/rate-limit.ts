import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getEnv } from "./env";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

// Local in-memory fallback when Upstash Redis is not configured in dev/test
const memoryStore = new Map<string, { count: number; resetAt: number }>();

let upstashRatelimit: Ratelimit | null = null;

function getUpstashRatelimit(requests: number, windowSeconds: number): Ratelimit | null {
  const env = getEnv();
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return null;
  }
  if (!upstashRatelimit) {
    const redis = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
    });
    upstashRatelimit = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(requests, `${windowSeconds} s`),
      analytics: true,
      prefix: "applyx_rl",
    });
  }
  return upstashRatelimit;
}

export async function checkRateLimit(
  identifier: string,
  options: { requests?: number; windowSeconds?: number; forceMemory?: boolean } = {}
): Promise<RateLimitResult> {
  const requests = options.requests ?? 30;
  const windowSeconds = options.windowSeconds ?? 60;

  const limiter = options.forceMemory ? null : getUpstashRatelimit(requests, windowSeconds);
  if (limiter) {
    try {
      const res = await limiter.limit(identifier);
      return {
        allowed: res.success,
        limit: res.limit,
        remaining: res.remaining,
        resetAt: res.reset,
      };
    } catch {
      // Fall through to memory fallback if Redis is temporarily unreachable
    }
  }

  const now = Date.now();
  const entry = memoryStore.get(identifier);
  if (!entry || entry.resetAt <= now) {
    const resetAt = now + windowSeconds * 1000;
    memoryStore.set(identifier, { count: 1, resetAt });
    return {
      allowed: true,
      limit: requests,
      remaining: requests - 1,
      resetAt,
    };
  }

  if (entry.count >= requests) {
    return {
      allowed: false,
      limit: requests,
      remaining: 0,
      resetAt: entry.resetAt,
    };
  }

  entry.count += 1;
  return {
    allowed: true,
    limit: requests,
    remaining: requests - entry.count,
    resetAt: entry.resetAt,
  };
}

export function resetMemoryRateLimiter() {
  memoryStore.clear();
}
