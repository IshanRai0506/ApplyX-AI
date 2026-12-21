/**
 * Unit tests for Stage 7F-E4G atomic discovery lock service, write fencing,
 * engine integration, and manual refresh / cron HTTP status mapping.
 *
 * NOTE: These unit tests use an in-memory mock transaction simulator. They
 * verify application-level logic, predicates, SQL text invariants, error
 * handling, and timer cleanup — they CANNOT prove real PostgreSQL MVCC,
 * FOR UPDATE / FOR SHARE blocking, or PgBouncer transaction-pooling behavior.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import { createMockLockSqlHandlers, createMockLockStore } from "../helpers/mock-discovery-lock";

const {
  prismaMock,
  withUserDbFencedMock,
  requireApiUserMock,
  checkRateLimitMock,
} = vi.hoisted(() => ({
  prismaMock: {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
    discoveryRun: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    job: {
      findMany: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    profile: {
      findMany: vi.fn(),
    },
  },
  withUserDbFencedMock: vi.fn(),
  requireApiUserMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: prismaMock,
  withUserDb: vi.fn(),
  withUserDbFenced: withUserDbFencedMock,
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: requireApiUserMock,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: checkRateLimitMock,
}));

import {
  acquireDiscoveryLock,
  assertLockOwnership,
  computeSafeLocalDeadlineMono,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_LEASE_DURATION_MS,
  DEFAULT_LEASE_SAFETY_MARGIN_MS,
  DiscoveryAlreadyRunningError,
  DiscoveryLeaseLostError,
  finalizeAndReleaseDiscoveryLock,
  renewDiscoveryLock,
  resolveDiscoveryLockConfig,
  runFencedDbWrite,
  WORLDWIDE_DISCOVERY_LOCK_KEY,
} from "@/services/discovery/lock";
import { runWorldwideDiscovery } from "@/services/discovery/engine";
import { POST as refreshPOST } from "@/app/api/discovery/refresh/route";

describe("Stage 7F-E4G — Atomic discovery lock unit tests (mocked DB)", () => {
  let fakeNowMs = 1_700_000_000_000;
  let store = createMockLockStore(() => fakeNowMs);
  let abandonedRuns: Array<{ runId: string; finishedAt: Date }> = [];
  let recordedSql: string[] = [];
  let runSeq = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    fakeNowMs = 1_700_000_000_000;
    abandonedRuns = [];
    recordedSql = [];
    runSeq = 0;
    store = createMockLockStore(() => fakeNowMs);
    const handlers = createMockLockSqlHandlers(store, (runId, finishedAt) => {
      abandonedRuns.push({ runId, finishedAt });
    });

    prismaMock.$queryRaw.mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      recordedSql.push(strings.join("?").replace(/\s+/g, " ").trim());
      return handlers.$queryRaw(strings, ...values);
    });
    prismaMock.$executeRaw.mockImplementation(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      recordedSql.push(strings.join("?").replace(/\s+/g, " ").trim());
      return handlers.$executeRaw(strings, ...values);
    });
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock)
    );
    prismaMock.discoveryRun.create.mockImplementation(async () => ({
      id: `00000000-0000-4000-8000-${String(++runSeq).padStart(12, "0")}`,
    }));
    prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.job.findMany.mockResolvedValue([]);
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.update.mockResolvedValue({});
    prismaMock.job.upsert.mockImplementation(async (args: { create: { sourceId: string } }) => ({
      id: `job-${args.create.sourceId}`,
    }));
    prismaMock.profile.findMany.mockResolvedValue([]);
    withUserDbFencedMock.mockImplementation(
      async (
        _userId: string,
        beforeRoleSwitch: (tx: typeof prismaMock) => Promise<void>,
        fn: (tx: Record<string, unknown>) => Promise<unknown>
      ) => {
        await beforeRoleSwitch(prismaMock);
        return fn({
          jobMatch: {
            findMany: vi.fn(async () => []),
            createMany: vi.fn(async (args: { data: unknown[] }) => ({ count: args.data.length })),
            update: vi.fn(async () => ({})),
          },
          notification: {
            findFirst: vi.fn(async () => null),
            create: vi.fn(async () => ({ id: "notif-1" })),
          },
        });
      }
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("validates default and custom lock configuration safely", () => {
    expect(resolveDiscoveryLockConfig()).toEqual({
      lockKey: WORLDWIDE_DISCOVERY_LOCK_KEY,
      leaseDurationMs: DEFAULT_LEASE_DURATION_MS,
      heartbeatIntervalMs: DEFAULT_HEARTBEAT_INTERVAL_MS,
      leaseSafetyMarginMs: DEFAULT_LEASE_SAFETY_MARGIN_MS,
    });

    expect(() => resolveDiscoveryLockConfig({ leaseDurationMs: 0 })).toThrow(RangeError);
    expect(() => resolveDiscoveryLockConfig({ leaseDurationMs: Number.NaN })).toThrow(RangeError);
    expect(() => resolveDiscoveryLockConfig({ heartbeatIntervalMs: -1 })).toThrow(RangeError);
    expect(() =>
      resolveDiscoveryLockConfig({ leaseDurationMs: 60_000, heartbeatIntervalMs: 60_000 })
    ).toThrow(RangeError);
    expect(() =>
      resolveDiscoveryLockConfig({ leaseDurationMs: 60_000, leaseSafetyMarginMs: 20_000 })
    ).toThrow(RangeError);
  });

  it("uses conservative monotonic local deadline math anchored before request start", () => {
    // Request started at mono=1000; DB granted 180s lease; safety margin 10s
    expect(computeSafeLocalDeadlineMono(1_000, 500_000, 680_000, 10_000)).toBe(171_000);
    // Inverted/expired DB response clamps cleanly to request start
    expect(computeSafeLocalDeadlineMono(1_000, 500_000, 499_000, 10_000)).toBe(1_000);
    // Margin larger than granted duration clamps cleanly to request start
    expect(computeSafeLocalDeadlineMono(1_000, 500_000, 505_000, 10_000)).toBe(1_000);
  });

  it("serializes two concurrent acquisition attempts so only one succeeds and zero extra DiscoveryRuns are created", async () => {
    let queue: Promise<unknown> = Promise.resolve();
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => {
      const next = queue.then(() => fn(prismaMock));
      queue = next.catch(() => {});
      return next;
    });

    const config = resolveDiscoveryLockConfig();
    const results = await Promise.allSettled([
      acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 8, config }),
      acquireDiscoveryLock({ triggeredBy: "MANUAL", sourcesQueried: 8, config }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      DiscoveryAlreadyRunningError
    );
    expect(prismaMock.discoveryRun.create).toHaveBeenCalledTimes(1);
  });

  it("rejects active unexpired lease and takes over expired lease while marking displaced run abandoned", async () => {
    const config = resolveDiscoveryLockConfig();
    const staleRunId = "99999999-9999-4999-8999-999999999999";

    // Active unexpired lease rejects
    store.setActiveLock(WORLDWIDE_DISCOVERY_LOCK_KEY, staleRunId, "active-tok", 30_000);
    await expect(
      acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 8, config })
    ).rejects.toBeInstanceOf(DiscoveryAlreadyRunningError);
    expect(prismaMock.discoveryRun.create).not.toHaveBeenCalled();

    // Expire lease and retry -> succeeds and marks displaced run abandoned
    fakeNowMs += 31_000;
    const lease = await acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 8, config });

    expect(lease.runId).not.toBe(staleRunId);
    expect(lease.ownerToken).not.toBe("active-tok");
    expect(abandonedRuns).toHaveLength(1);
    expect(abandonedRuns[0]?.runId).toBe(staleRunId);
  });

  it("enforces clock_timestamp(), timestamptz, and zero NOW() or AT TIME ZONE UTC on discovery_locks SQL", async () => {
    const config = resolveDiscoveryLockConfig();
    const lease = await acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 1, config });
    await renewDiscoveryLock(lease);
    await runFencedDbWrite(lease, async () => "ok");
    await finalizeAndReleaseDiscoveryLock(lease, { status: "COMPLETED" });

    expect(recordedSql.length).toBeGreaterThan(0);
    for (const sql of recordedSql) {
      expect(sql).not.toMatch(/\bNOW\s*\(/i);
      expect(sql).not.toMatch(/\btransaction_timestamp\s*\(/i);
      if (sql.includes("discovery_locks")) {
        expect(sql).not.toMatch(/AT TIME ZONE\s+'UTC'/i);
      }
    }
    expect(recordedSql.some((s) => s.includes("clock_timestamp() AS db_now"))).toBe(true);
    expect(recordedSql.some((s) => s.includes("FOR UPDATE"))).toBe(true);
    expect(recordedSql.some((s) => s.includes("FOR SHARE"))).toBe(true);
  });

  it("rejects owner-token mismatch, run-ID mismatch, and expired leases on assert/renew/finalize", async () => {
    const config = resolveDiscoveryLockConfig();
    const lease = await acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 1, config });

    // Owner-token mismatch
    await expect(
      assertLockOwnership(prismaMock as never, {
        lockKey: lease.lockKey,
        ownerToken: "wrong-token",
        runId: lease.runId,
        mode: "FOR SHARE",
      })
    ).rejects.toBeInstanceOf(DiscoveryLeaseLostError);

    // Run-ID mismatch
    await expect(
      assertLockOwnership(prismaMock as never, {
        lockKey: lease.lockKey,
        ownerToken: lease.ownerToken,
        runId: "11111111-1111-4111-8111-111111111111",
        mode: "FOR UPDATE",
      })
    ).rejects.toBeInstanceOf(DiscoveryLeaseLostError);

    // Lease expired even with NO takeover yet -> renewal and finalization must fail
    fakeNowMs += config.leaseDurationMs + 1;
    await expect(renewDiscoveryLock(lease)).rejects.toBeInstanceOf(DiscoveryLeaseLostError);
    await expect(
      finalizeAndReleaseDiscoveryLock(lease, { status: "COMPLETED" })
    ).rejects.toBeInstanceOf(DiscoveryLeaseLostError);
    expect(prismaMock.discoveryRun.updateMany).not.toHaveBeenCalled();
  });

  it("renews lease cleanly on heartbeat and atomically releases lock on finalization", async () => {
    const config = resolveDiscoveryLockConfig({
      leaseDurationMs: 180_000,
      heartbeatIntervalMs: 60_000,
      leaseSafetyMarginMs: 10_000,
    });
    let mono = 1_000;
    const lease = await acquireDiscoveryLock({
      triggeredBy: "CRON",
      sourcesQueried: 1,
      config,
      monotonicNow: () => mono,
    });
    expect(lease.safeLocalDeadlineMono).toBe(171_000);

    fakeNowMs += 60_000;
    mono = 61_000;
    const renewed = await renewDiscoveryLock(lease, () => mono);
    expect(renewed.pgLeaseExpiresAtMs).toBe(fakeNowMs + 180_000);
    expect(renewed.safeLocalDeadlineMono).toBe(231_000);

    await finalizeAndReleaseDiscoveryLock(lease, { status: "COMPLETED" });
    const row = store.locks.get(WORLDWIDE_DISCOVERY_LOCK_KEY);
    expect(row?.ownerToken).toBeNull();
    expect(row?.runId).toBeNull();
    expect(row?.leaseExpiresAt).toBeNull();
  });

  it("aborts engine cooperatively on lost ownership, does not increment newJobs on fenced rollback, and cleans up heartbeat timer", async () => {
    vi.useFakeTimers();
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    const adapterSignalSpy: AbortSignal[] = [];
    const seenLease = { stolen: false };

    prismaMock.job.upsert.mockImplementation(async (args: { create: { sourceId: string } }) => {
      if (!seenLease.stolen) {
        seenLease.stolen = true;
        // Simulate another run taking over mid-persistence
        store.setActiveLock(
          WORLDWIDE_DISCOVERY_LOCK_KEY,
          "88888888-8888-4888-8888-888888888888",
          "new-owner-token",
          180_000
        );
      }
      return { id: `job-${args.create.sourceId}` };
    });

    await expect(
      runWorldwideDiscovery({
        triggeredBy: "CRON",
        adapters: [
          {
            name: "MOCK",
            fetchJobs: async () => [],
            fetchJobsWithMeta: async (ctx) => {
              if (ctx?.signal) adapterSignalSpy.push(ctx.signal);
              return {
                status: "OK",
                jobs: [
                  {
                    title: "SWE",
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
                    description: "TypeScript backend role.",
                    postedAt: new Date("2026-12-20T00:00:00.000Z"),
                    expiresAt: null,
                    applicationUrl: "https://example.com/1",
                    atsPlatform: "MOCK",
                    source: "MOCK",
                    sourceId: "m-1",
                  },
                  {
                    title: "SWE 2",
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
                    description: "TypeScript backend role 2.",
                    postedAt: new Date("2026-12-20T00:00:00.000Z"),
                    expiresAt: null,
                    applicationUrl: "https://example.com/2",
                    atsPlatform: "MOCK",
                    source: "MOCK",
                    sourceId: "m-2",
                  },
                ],
              };
            },
          },
        ],
      })
    ).rejects.toBeInstanceOf(DiscoveryLeaseLostError);

    expect(adapterSignalSpy[0]?.aborted).toBe(true);
    expect(clearIntervalSpy).toHaveBeenCalled();
    // Stolen lock must NOT be cleared by the old owner
    expect(store.locks.get(WORLDWIDE_DISCOVERY_LOCK_KEY)?.ownerToken).toBe("new-owner-token");
    expect(prismaMock.discoveryRun.updateMany).not.toHaveBeenCalled();
  });

  it("verifies lock ownership inside withUserDbFenced before matching and notification writes", async () => {
    prismaMock.profile.findMany.mockResolvedValueOnce([
      {
        id: "p-1",
        userId: "11111111-1111-4111-8111-111111111111",
        summary: "TypeScript engineer",
        skills: [{ name: "TypeScript", category: "TECH" }],
        educations: [],
        experiences: [],
        projects: [],
        preferences: null,
      },
    ]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "j-1",
          title: "SWE",
          company: "Acme",
          country: "India",
          workMode: "ONSITE",
          employmentType: "FULL_TIME",
          salaryMax: null,
          description: "TypeScript backend role.",
          skills: ["TypeScript"],
          requiredSkills: ["TypeScript"],
          experienceLevel: "ENTRY",
        },
      ]);

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "MOCK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => ({
            status: "OK",
            jobs: [
              {
                title: "SWE",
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
                description: "TypeScript backend role.",
                postedAt: new Date("2026-12-20T00:00:00.000Z"),
                expiresAt: null,
                applicationUrl: "https://example.com/1",
                atsPlatform: "MOCK",
                source: "MOCK",
                sourceId: "m-1",
              },
            ],
          }),
        },
      ],
    });

    expect(summary.status).toBe("COMPLETED");
    // 1 fenced match tx + 1 fenced notification tx
    expect(withUserDbFencedMock).toHaveBeenCalledTimes(2);
    expect(recordedSql.filter((s) => s.includes("FOR SHARE")).length).toBeGreaterThanOrEqual(4);
  });

  it("handles transient heartbeat DB errors safely and fails closed past safeLocalDeadlineMono", async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    let mono = 0;
    const adapterDeferred = (() => {
      let resolve!: (v: { status: "ERROR"; jobs: []; error: string }) => void;
      const promise = new Promise<{ status: "ERROR"; jobs: []; error: string }>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    })();

    const signalSpy: AbortSignal[] = [];
    const runPromise = runWorldwideDiscovery({
      triggeredBy: "CRON",
      lock: {
        leaseDurationMs: 180_000,
        heartbeatIntervalMs: 60_000,
        leaseSafetyMarginMs: 10_000,
      },
      monotonicNow: () => mono,
      adapters: [
        {
          name: "SLOW",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async (ctx) => {
            if (ctx?.signal) signalSpy.push(ctx.signal);
            return adapterDeferred.promise;
          },
        },
      ],
    });

    await vi.advanceTimersByTimeAsync(0);
    // Simulate transient error during heartbeat while still within safeLocalDeadlineMono
    prismaMock.$transaction.mockRejectedValueOnce(new Error("pool temporarily exhausted"));
    mono = 60_000;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signalSpy[0]?.aborted).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      "Discovery heartbeat renewal failed transiently",
      expect.objectContaining({ source: "LEASE_HEARTBEAT", errorType: "Error" })
    );

    // Advance past safeLocalDeadlineMono (170_000) and DB lease expiry (180_000)
    // with another transient error -> fails closed and finalization rejects!
    prismaMock.$transaction.mockRejectedValueOnce(new Error("pool still exhausted"));
    mono = 175_000;
    fakeNowMs += 185_000;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signalSpy[0]?.aborted).toBe(true);

    adapterDeferred.resolve({ status: "ERROR", jobs: [], error: "cancelled" });
    await expect(runPromise).rejects.toBeInstanceOf(DiscoveryLeaseLostError);
  });

  it("maps DiscoveryAlreadyRunningError to HTTP 409 in manual refresh route and hides raw error text on 500", async () => {
    requireApiUserMock.mockResolvedValue({ user: { id: "11111111-1111-4111-8111-111111111111" } });
    checkRateLimitMock.mockResolvedValue({ allowed: true });

    // Active lock -> HTTP 409
    store.setActiveLock(
      WORLDWIDE_DISCOVERY_LOCK_KEY,
      "22222222-2222-4222-8222-222222222222",
      "other-owner",
      180_000
    );
    const conflictRes = await refreshPOST();
    expect(conflictRes.status).toBe(409);
    expect(await conflictRes.json()).toEqual({
      ok: false,
      error: "A discovery run is already in progress.",
    });

    // Unexpected DB error -> HTTP 500 without leaking raw message
    store.reset();
    prismaMock.$transaction.mockRejectedValueOnce(new Error("secret postgres connection string"));
    const errorRes = await refreshPOST();
    expect(errorRes.status).toBe(500);
    const body = await errorRes.json();
    expect(body).toEqual({
      ok: false,
      error: "Worldwide job discovery failed.",
    });
    expect(JSON.stringify(body)).not.toContain("secret postgres");
  });

  it("guards stale-run abandonment SQL against JSON literal null and non-array errors", async () => {
    const config = resolveDiscoveryLockConfig();
    const staleRunId = "77777777-7777-4777-8777-777777777777";
    store.setExpiredLock(WORLDWIDE_DISCOVERY_LOCK_KEY, staleRunId, "stale-tok", 60_000);

    await acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 1, config });

    const abandonSql = recordedSql.find(
      (sql) =>
        sql.includes("UPDATE public.discovery_runs") &&
        sql.includes("abandoned after lock lease expiration")
    );
    expect(abandonSql).toBeDefined();
    expect(abandonSql).toContain("CASE WHEN jsonb_typeof(\"errors\") = 'array' THEN \"errors\" ELSE '[]'::jsonb END");
    expect(abandonSql).not.toContain("COALESCE(\"errors\", '[]'::jsonb)");
    expect(abandonSql).toContain("WHERE \"id\" = ?::uuid AND \"status\" = 'RUNNING'");
  });

  it("skips finalizeAndReleaseDiscoveryLock entirely when leaseLost is already set", async () => {
    const errorLogSpy = vi.spyOn(logger, "error").mockImplementation(() => {});

    // Simulate phase renewal throwing DiscoveryLeaseLostError right before persistence
    const origTx = prismaMock.$transaction.getMockImplementation()!;
    let txCount = 0;
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => {
      txCount += 1;
      if (txCount === 2) {
        // 1st tx = acquireDiscoveryLock; 2nd tx = renewBeforePhase("persistence")
        throw new DiscoveryLeaseLostError("Ownership lost before persistence");
      }
      return origTx(fn);
    });

    await expect(
      runWorldwideDiscovery({
        triggeredBy: "CRON",
        adapters: [
          {
            name: "MOCK",
            fetchJobs: async () => [],
            fetchJobsWithMeta: async () => ({ status: "OK", jobs: [] }),
          },
        ],
      })
    ).rejects.toBeInstanceOf(DiscoveryLeaseLostError);

    // Only acquire (tx 1) and failed phase renewal (tx 2) ran — NO finalization tx (tx 3)
    expect(txCount).toBe(2);
    expect(prismaMock.discoveryRun.updateMany).not.toHaveBeenCalled();
    expect(
      recordedSql.some(
        (sql) => sql.includes("UPDATE public.discovery_locks") && sql.includes('"ownerToken" = NULL')
      )
    ).toBe(false);
    expect(errorLogSpy).toHaveBeenCalledWith(
      "Discovery run failed",
      expect.objectContaining({
        source: "LEASE_LOST",
        errorType: "DiscoveryLeaseLostError",
        phase: "EXECUTE",
      })
    );
  });

  it("suppresses misleading warnings from an in-flight heartbeat settling after run finishes", async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

    let rejectHeartbeat!: (err: unknown) => void;
    const pendingHeartbeat = new Promise<never>((_res, rej) => {
      rejectHeartbeat = rej;
    });

    const adapterDeferred = (() => {
      let resolve!: (v: { status: "OK"; jobs: [] }) => void;
      const promise = new Promise<{ status: "OK"; jobs: [] }>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    })();

    const origTx = prismaMock.$transaction.getMockImplementation()!;
    let heartbeatStarted = false;
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => {
      // Hold the 2nd tx (the first background heartbeat tick) open
      if (prismaMock.$transaction.mock.calls.length === 2) {
        heartbeatStarted = true;
        return pendingHeartbeat;
      }
      return origTx(fn);
    });

    const runPromise = runWorldwideDiscovery({
      triggeredBy: "CRON",
      lock: {
        leaseDurationMs: 180_000,
        heartbeatIntervalMs: 60_000,
        leaseSafetyMarginMs: 10_000,
      },
      adapters: [
        {
          name: "SLOW_OK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => adapterDeferred.promise,
        },
      ],
    });

    await vi.advanceTimersByTimeAsync(0);
    // Fire heartbeat interval so an in-flight renewal starts
    await vi.advanceTimersByTimeAsync(60_000);
    expect(heartbeatStarted).toBe(true);

    // Finish the discovery run while the heartbeat promise is still pending
    adapterDeferred.resolve({ status: "OK", jobs: [] });
    const summary = await runPromise;
    expect(summary.status).toBe("COMPLETED");

    // Now reject the stale in-flight heartbeat after run completion
    rejectHeartbeat(new Error("late transient pool error"));
    await vi.advanceTimersByTimeAsync(0);

    expect(warnSpy).not.toHaveBeenCalledWith(
      "Discovery heartbeat renewal failed transiently",
      expect.anything()
    );
  });
});
