import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJsonWithRetry, parseRetryAfterMs } from "@/services/discovery/http";
import { greenhouseAdapter } from "@/services/discovery/adapters/ats-public";
import { runWorldwideDiscovery } from "@/services/discovery/engine";
import { prisma } from "@/lib/prisma";
import type { JobSourceAdapter, NormalizedJob } from "@/services/discovery/types";
import { buildMockTxFromPrisma, createMockLockStore } from "../helpers/mock-discovery-lock";

function sampleNormalizedJob(overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    title: "Software Engineer I",
    company: "Acme",
    country: "India",
    city: "Bengaluru",
    location: "Bengaluru, India",
    workMode: "ONSITE",
    employmentType: "FULL_TIME",
    experienceLevel: "ENTRY",
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    requiredSkills: [],
    preferredSkills: [],
    skills: [],
    description: "Build reliable systems.",
    postedAt: new Date("2026-12-15T00:00:00.000Z"),
    expiresAt: null,
    applicationUrl: "https://boards.greenhouse.io/acme/jobs/1",
    atsPlatform: "GREENHOUSE",
    source: "GREENHOUSE",
    sourceId: "acme:1",
    ...overrides,
  };
}

describe("Stage 7D-A — Shared HTTP resilience helper (fetchJsonWithRetry)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns ok result on valid JSON response", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ jobs: [1, 2] }), { status: 200 }));
    const res = await fetchJsonWithRetry<{ jobs: number[] }>("https://example.com/api", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res).toEqual({ ok: true, status: 200, data: { jobs: [1, 2] } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not retry permanent HTTP 404 or 401 failures", async () => {
    const sleep = vi.fn(async () => {});
    const fetch404 = vi.fn(async () => new Response("Not found", { status: 404 }));
    const res404 = await fetchJsonWithRetry("https://example.com/404", {
      fetchImpl: fetch404 as unknown as typeof fetch,
      sleep,
      maxRetries: 2,
    });
    expect(res404).toEqual({
      ok: false,
      kind: "HTTP_PERMANENT",
      status: 404,
      message: "HTTP 404",
    });
    expect(fetch404).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();

    const fetch401 = vi.fn(async () => new Response("Unauthorized", { status: 401 }));
    const res401 = await fetchJsonWithRetry("https://example.com/401", {
      fetchImpl: fetch401 as unknown as typeof fetch,
      sleep,
      maxRetries: 2,
    });
    expect(res401.ok).toBe(false);
    if (!res401.ok) expect(res401.kind).toBe("HTTP_PERMANENT");
    expect(fetch401).toHaveBeenCalledTimes(1);
  });

  it("does not retry invalid JSON responses", async () => {
    const sleep = vi.fn(async () => {});
    const fetchBadJson = vi.fn(async () => new Response("{not-json", { status: 200 }));
    const res = await fetchJsonWithRetry("https://example.com/bad-json", {
      fetchImpl: fetchBadJson as unknown as typeof fetch,
      sleep,
      maxRetries: 2,
    });
    expect(res).toEqual({
      ok: false,
      kind: "INVALID_JSON",
      status: 200,
      message: "Invalid JSON response",
    });
    expect(fetchBadJson).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("honors Retry-After on HTTP 429 and recovers on retry", async () => {
    expect(parseRetryAfterMs("2")).toBe(2000);
    const sleep = vi.fn(async () => {});
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("Rate limited", { status: 429, headers: { "Retry-After": "2" } })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const res = await fetchJsonWithRetry<{ ok: boolean }>("https://example.com/429", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      maxRetries: 1,
    });
    expect(res).toEqual({ ok: true, status: 200, data: { ok: true } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("retries HTTP 503 with bounded backoff and recovers, or reports exhaustion", async () => {
    const sleep = vi.fn(async () => {});
    const recoverFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ recovered: true }), { status: 200 }));

    const okRes = await fetchJsonWithRetry<{ recovered: boolean }>("https://example.com/503", {
      fetchImpl: recoverFetch as unknown as typeof fetch,
      sleep,
      random: () => 0,
      baseDelayMs: 100,
      maxRetries: 1,
    });
    expect(okRes).toEqual({ ok: true, status: 200, data: { recovered: true } });
    expect(sleep).toHaveBeenCalledWith(100);

    const exhaustFetch = vi.fn(async () => new Response("Unavailable", { status: 503 }));
    const errRes = await fetchJsonWithRetry("https://example.com/503-fail", {
      fetchImpl: exhaustFetch as unknown as typeof fetch,
      sleep,
      random: () => 0,
      maxRetries: 1,
    });
    expect(errRes).toEqual({
      ok: false,
      kind: "HTTP_TRANSIENT",
      status: 503,
      message: "HTTP 503",
    });
    expect(exhaustFetch).toHaveBeenCalledTimes(2);
  });

  it("handles network failures and timeouts cleanly without leaking timers", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const sleep = vi.fn(async () => {});

    const netFetch = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    const netRes = await fetchJsonWithRetry("https://example.com/net", {
      fetchImpl: netFetch as unknown as typeof fetch,
      sleep,
      maxRetries: 1,
    });
    expect(netRes).toEqual({
      ok: false,
      kind: "NETWORK",
      message: "Network request failed",
    });
    expect(netFetch).toHaveBeenCalledTimes(2);

    const timeoutFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        })
    );
    const timeoutRes = await fetchJsonWithRetry("https://example.com/timeout", {
      fetchImpl: timeoutFetch as unknown as typeof fetch,
      timeoutMs: 15,
      sleep,
      maxRetries: 0,
    });
    expect(timeoutRes.ok).toBe(false);
    if (!timeoutRes.ok) expect(timeoutRes.kind).toBe("TIMEOUT");
    expect(clearSpy).toHaveBeenCalled();
  });
});

describe("Stage 7D-A — ATS adapter metadata & board failure isolation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GREENHOUSE_BOARDS;
  });

  it("reports UNCONFIGURED when provider is explicitly disabled via empty board list", async () => {
    process.env.GREENHOUSE_BOARDS = "";
    const res = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(res).toEqual({ jobs: [], status: "UNCONFIGURED" });
  });

  it("reports OK with 0 jobs when configured board returns empty list", async () => {
    process.env.GREENHOUSE_BOARDS = "empty-co";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ jobs: [] }), { status: 200 }))
    );

    const res = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(res).toEqual({ jobs: [], status: "OK" });
  });

  it("isolates 404 or invalid JSON on one board and returns PARTIAL with successful board jobs", async () => {
    process.env.GREENHOUSE_BOARDS = "bad-slug,bad-json,good-co";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/bad-slug/")) {
          return new Response("Not Found", { status: 404 });
        }
        if (url.includes("/bad-json/")) {
          return new Response("{broken", { status: 200 });
        }
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 101,
                title: "SDE-1",
                updated_at: "2026-12-16T00:00:00Z",
                absolute_url: "https://boards.greenhouse.io/good-co/jobs/101",
                location: { name: "Bengaluru, India" },
                content: "<p>0-1 years experience</p>",
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const res = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]?.company).toBe("good-co");
    expect(res.boardErrors).toHaveLength(2);
    expect(res.boardErrors?.[0]?.board).toBe("bad-slug");
    expect(res.boardErrors?.[1]?.kind).toBe("INVALID_JSON");
  });

  it("reports ERROR when all configured boards fail", async () => {
    process.env.GREENHOUSE_BOARDS = "bad1,bad2";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not Found", { status: 404 }))
    );

    const res = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("ERROR");
    expect(res.jobs).toHaveLength(0);
    expect(res.boardErrors).toHaveLength(2);
  });
});

describe("Stage 7D-A — Discovery engine integration & false-expiry protection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function stubEngineDb() {
    const lockStore = createMockLockStore();
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );
    vi.spyOn(prisma.discoveryRun, "findFirst").mockResolvedValueOnce(null);
    vi.spyOn(prisma.discoveryRun, "create").mockResolvedValueOnce({
      id: "run-7da",
      triggeredBy: "MANUAL",
      status: "RUNNING",
      sourcesQueried: 3,
      jobsFound: 0,
      newJobs: 0,
      expiredRemoved: 0,
      matchesCreated: 0,
      sourceStatuses: null,
      errors: null,
      startedAt: new Date(),
      finishedAt: null,
    });
    vi.spyOn(prisma.job, "findMany").mockResolvedValueOnce([]);
    vi.spyOn(prisma.job, "upsert").mockResolvedValue({ id: "j-new" } as never);
    const expireSpy = vi.spyOn(prisma.job, "updateMany").mockResolvedValueOnce({ count: 0 });
    vi.spyOn(prisma.profile, "findMany").mockResolvedValueOnce([]);
    vi.spyOn(prisma.discoveryRun, "updateMany").mockResolvedValueOnce({ count: 1 });
    return { expireSpy };
  }

  it("supports legacy, metadata-aware, PARTIAL, and UNCONFIGURED sources without false expiry", async () => {
    const { expireSpy } = stubEngineDb();

    const legacyOk: JobSourceAdapter = {
      name: "LEGACY_OK",
      fetchJobs: async () => [sampleNormalizedJob({ source: "LEGACY_OK", sourceId: "l1" })],
    };
    const metaPartial: JobSourceAdapter = {
      name: "META_PARTIAL",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({
        jobs: [sampleNormalizedJob({ source: "META_PARTIAL", sourceId: "m1", title: "Backend Intern" })],
        status: "PARTIAL",
        error: "bad-board: HTTP 404",
      }),
    };
    const unconfigured: JobSourceAdapter = {
      name: "GREENHOUSE",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({ jobs: [], status: "UNCONFIGURED" }),
    };

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [legacyOk, metaPartial, unconfigured],
    });

    expect(summary.status).toBe("PARTIAL");
    expect(summary.jobsFound).toBe(2);
    expect(summary.sourceStatuses.LEGACY_OK?.status).toBe("OK");
    expect(summary.sourceStatuses.META_PARTIAL?.status).toBe("PARTIAL");
    expect(summary.sourceStatuses.GREENHOUSE?.status).toBe("UNCONFIGURED");

    // Both PARTIAL and UNCONFIGURED sources must be protected from stale-job expiry
    expect(expireSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            expect.objectContaining({
              source: { notIn: ["META_PARTIAL", "GREENHOUSE"] },
            }),
          ]),
        }),
      })
    );
  });

  it("marks run COMPLETED when sources are OK and UNCONFIGURED only", async () => {
    stubEngineDb();

    const okSource: JobSourceAdapter = {
      name: "REMOTIVE",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({
        jobs: [sampleNormalizedJob({ source: "REMOTIVE", sourceId: "r1" })],
        status: "OK",
      }),
    };
    const unconfigured: JobSourceAdapter = {
      name: "LEVER",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({ jobs: [], status: "UNCONFIGURED" }),
    };

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [okSource, unconfigured],
    });
    expect(summary.status).toBe("COMPLETED");
  });

  it("marks run FAILED when all configured adapters error", async () => {
    stubEngineDb();

    const err1: JobSourceAdapter = {
      name: "REMOTIVE",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({ jobs: [], status: "ERROR", error: "HTTP 503" }),
    };
    const err2: JobSourceAdapter = {
      name: "REMOTEOK",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({ jobs: [], status: "ERROR", error: "TIMEOUT" }),
    };

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [err1, err2],
    });
    expect(summary.status).toBe("FAILED");
    expect(summary.jobsFound).toBe(0);
  });
});
