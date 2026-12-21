import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import type {
  AdapterFetchContext,
  AdapterResult,
  JobSourceAdapter,
  NormalizedJob,
} from "@/services/discovery/types";
import { createMockLockSqlHandlers, createMockLockStore } from "../helpers/mock-discovery-lock";

const lockStore = createMockLockStore();
const lockSql = createMockLockSqlHandlers(lockStore);

const { prismaMock, withUserDbMock, txMock } = vi.hoisted(() => {
  const tx = {
    jobMatch: {
      findMany: vi.fn(async () => []),
      createMany: vi.fn(async (args: { data: unknown[] }) => ({ count: args.data.length })),
      update: vi.fn(async () => ({})),
    },
    notification: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: "notif-1" })),
    },
  };

  return {
    txMock: tx,
    withUserDbMock: vi.fn(async (_userId: string, fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx)
    ),
    prismaMock: {
      $queryRaw: vi.fn(),
      $executeRaw: vi.fn(),
      $transaction: vi.fn(),
      discoveryRun: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: "run-e3b-1" })),
        update: vi.fn(async (args: unknown) => args),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      job: {
        findMany: vi.fn(async () => [] as unknown[]),
        updateMany: vi.fn(async () => ({ count: 0 })),
        update: vi.fn(async () => ({})),
        upsert: vi.fn(async (args: { create: { sourceId: string } }) => ({
          id: `db-${args.create.sourceId}`,
        })),
      },
      profile: {
        findMany: vi.fn(async () => [] as unknown[]),
      },
    },
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: prismaMock,
  withUserDb: withUserDbMock,
  withUserDbFenced: vi.fn(
    async (
      userId: string,
      beforeRoleSwitch: (txArg: typeof prismaMock) => Promise<void>,
      fn: (txArg: typeof txMock) => Promise<unknown>
    ) => {
      await beforeRoleSwitch(prismaMock);
      return withUserDbMock(userId, fn);
    }
  ),
}));

import { runWorldwideDiscovery } from "@/services/discovery/engine";

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeJob(source: string, sourceId: string, title = "Software Engineer"): NormalizedJob {
  return {
    title,
    company: `Company ${sourceId}`,
    country: "India",
    city: "Bengaluru",
    location: "Bengaluru, India",
    workMode: "HYBRID",
    employmentType: "FULL_TIME",
    experienceLevel: "ENTRY",
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    requiredSkills: ["TypeScript"],
    preferredSkills: [],
    skills: ["TypeScript"],
    description: "Build backend services in TypeScript and PostgreSQL.",
    postedAt: new Date("2026-12-19T00:00:00.000Z"),
    expiresAt: null,
    applicationUrl: `https://example.com/jobs/${source.toLowerCase()}-${sourceId}`,
    atsPlatform: source,
    source,
    sourceId,
  };
}

function makeProfile(index: number) {
  return {
    id: `profile-${String(index).padStart(3, "0")}`,
    userId: `user-${String(index).padStart(3, "0")}`,
    summary: "TypeScript engineer",
    skills: [{ name: "TypeScript", category: "TECH" }],
    educations: [],
    experiences: [],
    projects: [],
    preferences: {
      excludedCompanies: [],
      preferredWorkModes: [],
      preferredEmployment: [],
      targetSalaryMin: null,
      excludedKeywords: [],
      preferredCompanies: [],
    },
  };
}

describe("Stage 7F-E3B — Engine-Level Deadline Propagation & Cooperative Cancellation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lockStore.reset();
    prismaMock.$queryRaw.mockImplementation(lockSql.$queryRaw);
    prismaMock.$executeRaw.mockImplementation(lockSql.$executeRaw);
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock)
    );
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-e3b-1" });
    prismaMock.discoveryRun.update.mockImplementation(async (args: unknown) => args);
    prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.job.findMany.mockResolvedValue([]);
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.update.mockResolvedValue({});
    prismaMock.job.upsert.mockImplementation(async (args: { create: { sourceId: string } }) => ({
      id: `db-${args.create.sourceId}`,
    }));
    prismaMock.profile.findMany.mockResolvedValue([]);
    withUserDbMock.mockImplementation(
      async (_userId: string, fn: (client: typeof txMock) => Promise<unknown>) => fn(txMock)
    );
    txMock.jobMatch.findMany.mockResolvedValue([]);
    txMock.jobMatch.createMany.mockImplementation(async (args: { data: unknown[] }) => ({
      count: args.data.length,
    }));
    txMock.notification.findFirst.mockResolvedValue(null);
    txMock.notification.create.mockResolvedValue({ id: "notif-1" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("1. runs normal discovery unchanged when deadline has not expired", async () => {
    const fakeNow = 1_000_000;
    const adapter: JobSourceAdapter = {
      name: "MOCK_OK",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({
        status: "OK",
        jobs: [makeJob("MOCK_OK", "1")],
      }),
    };

    prismaMock.profile.findMany.mockResolvedValueOnce([makeProfile(1)]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([
        {
          id: "db-1",
          title: "Software Engineer",
          company: "Company 1",
          country: "India",
          workMode: "HYBRID",
          employmentType: "FULL_TIME",
          salaryMax: null,
          description: "Build backend services in TypeScript and PostgreSQL.",
          skills: ["TypeScript"],
          requiredSkills: ["TypeScript"],
          experienceLevel: "ENTRY",
        },
      ]);

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [adapter],
      now: () => fakeNow,
      maxDurationMs: 60_000,
    });

    expect(summary.status).toBe("COMPLETED");
    expect(summary.jobsFound).toBe(1);
    expect(summary.newJobs).toBe(1);
    expect(summary.matchesCreated).toBe(1);
    expect(prismaMock.job.upsert).toHaveBeenCalledTimes(1);
    expect(prismaMock.job.updateMany).toHaveBeenCalledTimes(1); // expiry
    expect(withUserDbMock).toHaveBeenCalledTimes(2); // match + notification
    expect(prismaMock.discoveryRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "COMPLETED",
          errors: [],
        }),
      })
    );
  });

  it("2. starts no adapter or database job requests when deadline is already expired", async () => {
    const fakeNow = 5_000_000;
    const fetchMetaSpy = vi.fn(async () => ({ status: "OK" as const, jobs: [] }));
    const fetchLegacySpy = vi.fn(async () => []);
    const adapters: JobSourceAdapter[] = [
      { name: "SRC_A", fetchJobs: fetchLegacySpy, fetchJobsWithMeta: fetchMetaSpy },
      { name: "SRC_B", fetchJobs: fetchLegacySpy },
    ];

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters,
      now: () => fakeNow,
      deadlineAt: fakeNow,
    });

    expect(fetchMetaSpy).not.toHaveBeenCalled();
    expect(fetchLegacySpy).not.toHaveBeenCalled();
    expect(prismaMock.job.findMany).not.toHaveBeenCalled();
    expect(prismaMock.job.upsert).not.toHaveBeenCalled();
    expect(prismaMock.job.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.profile.findMany).not.toHaveBeenCalled();
    expect(withUserDbMock).not.toHaveBeenCalled();
    expect(summary.status).toBe("FAILED");
    expect(summary.sourceStatuses.SRC_A?.status).toBe("ERROR");
    expect(summary.sourceStatuses.SRC_B?.status).toBe("ERROR");
    expect(prismaMock.discoveryRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errors: [
            expect.objectContaining({
              source: "DEADLINE",
              message: "Discovery deadline exceeded during adapters",
            }),
          ],
        }),
      })
    );
  });

  it("3. skips adapter launch when externally cancelled before start and records CANCELLED", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMetaSpy = vi.fn(async () => ({ status: "OK" as const, jobs: [] }));

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [{ name: "SRC_A", fetchJobs: async () => [], fetchJobsWithMeta: fetchMetaSpy }],
      signal: controller.signal,
    });

    expect(fetchMetaSpy).not.toHaveBeenCalled();
    expect(summary.status).toBe("FAILED");
    expect(prismaMock.discoveryRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errors: [
            expect.objectContaining({
              source: "CANCELLED",
              message: "Discovery cancelled during adapters",
            }),
          ],
        }),
      })
    );
  });

  it("4 & 5 & 6. passes the same signal and deadline to all adapters, handles cancellation while running, and preserves completed results as PARTIAL", async () => {
    const fakeNow = 2_000_000;
    const deadlineAt = fakeNow + 30_000;
    const controller = new AbortController();
    const receivedContexts: Array<AdapterFetchContext | undefined> = [];
    const adapterBDeferred = makeDeferred<AdapterResult>();

    const adapterA: JobSourceAdapter = {
      name: "SRC_OK",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async (ctx) => {
        receivedContexts.push(ctx);
        return {
          status: "OK",
          jobs: [makeJob("SRC_OK", "ok-1")],
        };
      },
    };
    const adapterB: JobSourceAdapter = {
      name: "SRC_ATS",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async (ctx) => {
        receivedContexts.push(ctx);
        controller.abort();
        return adapterBDeferred.promise;
      },
    };
    const adapterC: JobSourceAdapter = {
      name: "SRC_NON_ATS",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async (ctx) => {
        receivedContexts.push(ctx);
        // Deliberately non-standard message to prove engine does NOT parse cancellation strings
        return {
          status: "ERROR",
          jobs: [],
          error: "Upstream stopped",
        };
      },
    };

    const runPromise = runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [adapterA, adapterB, adapterC],
      signal: controller.signal,
      now: () => fakeNow,
      deadlineAt,
      maxDurationMs: 60_000, // looser than deadlineAt; earlier deadlineAt must win
    });

    adapterBDeferred.resolve({
      status: "PARTIAL",
      jobs: [makeJob("SRC_ATS", "ats-1")],
      boardErrors: [
        {
          board: "board-2",
          kind: "CANCELLED",
          message: "Cancelled before board request started",
        },
      ],
      error: "board-2: Cancelled before board request started",
    });

    const summary = await runPromise;

    expect(receivedContexts).toHaveLength(3);
    expect(receivedContexts[0]?.signal).toBe(receivedContexts[1]?.signal);
    expect(receivedContexts[1]?.signal).toBe(receivedContexts[2]?.signal);
    expect(receivedContexts[0]?.signal?.aborted).toBe(true);
    expect(receivedContexts[0]?.deadlineAt).toBe(deadlineAt);
    expect(receivedContexts[1]?.deadlineAt).toBe(deadlineAt);
    expect(receivedContexts[2]?.deadlineAt).toBe(deadlineAt);

    // Completed adapter jobs and structured ATS boardErrors are preserved
    expect(summary.status).toBe("PARTIAL");
    expect(summary.jobsFound).toBe(2);
    expect(summary.sourceStatuses.SRC_OK).toEqual({ status: "OK", count: 1 });
    expect(summary.sourceStatuses.SRC_ATS?.boardErrors).toEqual([
      {
        board: "board-2",
        kind: "CANCELLED",
        message: "Cancelled before board request completed",
      },
    ]);
    expect(summary.sourceStatuses.SRC_NON_ATS).toEqual({
      status: "ERROR",
      count: 0,
      error: "Adapter request failed",
    });

    // Cancellation during adapters prevents launching persistence, expiry, or matching DB work
    expect(prismaMock.job.findMany).not.toHaveBeenCalled();
    expect(prismaMock.job.upsert).not.toHaveBeenCalled();
    expect(prismaMock.job.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.profile.findMany).not.toHaveBeenCalled();
  });

  it("7 & 8. awaits in-flight persistence writes while starting no new writes after cancellation", async () => {
    const controller = new AbortController();
    const firstBatchDeferreds = [
      makeDeferred<{ id: string }>(),
      makeDeferred<{ id: string }>(),
      makeDeferred<{ id: string }>(),
      makeDeferred<{ id: string }>(),
    ];
    let upsertCalls = 0;

    prismaMock.job.upsert.mockImplementation(async (args: { create: { sourceId: string } }) => {
      const idx = upsertCalls++;
      if (idx < 4) {
        if (idx === 3) {
          controller.abort();
        }
        return firstBatchDeferreds[idx]!.promise;
      }
      throw new Error(`Unexpected upsert after cancellation: ${args.create.sourceId}`);
    });

    const jobs = Array.from({ length: 8 }, (_, i) => makeJob("MOCK_OK", `j-${i + 1}`));
    const runPromise = runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "MOCK_OK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => ({ status: "OK", jobs }),
        },
      ],
      signal: controller.signal,
    });

    for (let i = 0; i < 20 && upsertCalls < 4; i++) {
      await new Promise((r) => setImmediate(r));
    }
    expect(upsertCalls).toBe(4);
    expect(prismaMock.discoveryRun.updateMany).not.toHaveBeenCalled();

    // Resolve all 4 in-flight writes and ensure finalization waits for them
    firstBatchDeferreds.forEach((d, i) => d.resolve({ id: `db-j-${i + 1}` }));
    const summary = await runPromise;

    expect(upsertCalls).toBe(4);
    expect(summary.newJobs).toBe(4);
    expect(summary.status).toBe("PARTIAL");
    // Expiry and matching skipped after persistence cancellation
    expect(prismaMock.job.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.profile.findMany).not.toHaveBeenCalled();
    expect(prismaMock.discoveryRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PARTIAL",
          newJobs: 4,
          errors: [
            expect.objectContaining({
              source: "CANCELLED",
              message: "Discovery cancelled during persistence",
            }),
          ],
        }),
      })
    );
  });

  it("9 & 10. stops profile pagination at the next safe boundary and launches no matching transactions after cancellation", async () => {
    let fakeNow = 10_000;
    const deadlineAt = 10_500;
    const batch1 = Array.from({ length: 25 }, (_, i) => makeProfile(i + 1));
    const batch2 = [makeProfile(26)];

    let profileBatchCalls = 0;
    prismaMock.profile.findMany.mockImplementation(async () => {
      profileBatchCalls += 1;
      return profileBatchCalls === 1 ? batch1 : batch2;
    });
    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([
        {
          id: "db-1",
          title: "Software Engineer",
          company: "Company 1",
          country: "India",
          workMode: "HYBRID",
          employmentType: "FULL_TIME",
          salaryMax: null,
          description: "Build backend services in TypeScript and PostgreSQL.",
          skills: ["TypeScript"],
          requiredSkills: ["TypeScript"],
          experienceLevel: "ENTRY",
        },
      ]);

    // Expire deadline immediately after the 25th user's notification completes, before fetching page 2
    let matchTxCalls = 0;
    withUserDbMock.mockImplementation(async (_userId: string, fn: (tx: typeof txMock) => Promise<unknown>) => {
      const result = await fn(txMock);
      if (withUserDbMock.mock.calls.length === 50) {
        fakeNow = deadlineAt; // batch 1 finished (25 matches + 25 notifications)
      }
      return result;
    });
    txMock.jobMatch.createMany.mockImplementation(async (args: { data: unknown[] }) => {
      matchTxCalls += 1;
      return { count: args.data.length };
    });

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "MOCK_OK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => ({ status: "OK", jobs: [makeJob("MOCK_OK", "1")] }),
        },
      ],
      now: () => fakeNow,
      deadlineAt,
    });

    expect(profileBatchCalls).toBe(1);
    expect(matchTxCalls).toBe(25);
    expect(summary.matchesCreated).toBe(25);
    expect(summary.status).toBe("PARTIAL");

    // Now verify matching stops before starting even the next user's transaction when cancelled mid-batch
    vi.clearAllMocks();
    lockStore.reset();
    prismaMock.$queryRaw.mockImplementation(lockSql.$queryRaw);
    prismaMock.$executeRaw.mockImplementation(lockSql.$executeRaw);
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock)
    );
    let midBatchNow = 20_000;
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-e3b-2" });
    prismaMock.discoveryRun.update.mockImplementation(async (args: unknown) => args);
    prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "db-1",
          title: "Software Engineer",
          company: "Company 1",
          country: "India",
          workMode: "HYBRID",
          employmentType: "FULL_TIME",
          salaryMax: null,
          description: "Build backend services in TypeScript and PostgreSQL.",
          skills: ["TypeScript"],
          requiredSkills: ["TypeScript"],
          experienceLevel: "ENTRY",
        },
      ]);
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.upsert.mockResolvedValue({ id: "db-1" });
    prismaMock.profile.findMany.mockResolvedValue([makeProfile(1), makeProfile(2), makeProfile(3)]);

    let midBatchUserCalls = 0;
    withUserDbMock.mockImplementation(async (_userId: string, fn: (tx: typeof txMock) => Promise<unknown>) => {
      midBatchUserCalls += 1;
      const out = await fn(txMock);
      if (midBatchUserCalls === 2) {
        // User 1 match + notification finished; expire before user 2 starts
        midBatchNow = 21_000;
      }
      return out;
    });

    const midSummary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "MOCK_OK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => ({ status: "OK", jobs: [makeJob("MOCK_OK", "1")] }),
        },
      ],
      now: () => midBatchNow,
      deadlineAt: 20_500,
    });

    expect(midBatchUserCalls).toBe(2);
    expect(midSummary.matchesCreated).toBe(1);
    expect(midSummary.status).toBe("PARTIAL");
  });

  it("11. preserves notification isolation and skips notification transaction when cancelled after match commit", async () => {
    let fakeNow = 30_000;
    const deadlineAt = 30_500;
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

    prismaMock.profile.findMany.mockResolvedValueOnce([makeProfile(1)]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "db-1",
          title: "Software Engineer",
          company: "Company 1",
          country: "India",
          workMode: "HYBRID",
          employmentType: "FULL_TIME",
          salaryMax: null,
          description: "Build backend services in TypeScript and PostgreSQL.",
          skills: ["TypeScript"],
          requiredSkills: ["TypeScript"],
          experienceLevel: "ENTRY",
        },
      ]);

    withUserDbMock.mockImplementationOnce(async (_userId: string, fn: (tx: typeof txMock) => Promise<unknown>) => {
      const out = await fn(txMock);
      fakeNow = deadlineAt; // Expire right after matching tx commits, before notification tx starts
      return out;
    });

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "MOCK_OK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => ({ status: "OK", jobs: [makeJob("MOCK_OK", "1")] }),
        },
      ],
      now: () => fakeNow,
      deadlineAt,
    });

    expect(withUserDbMock).toHaveBeenCalledTimes(1); // match committed, notification skipped
    expect(txMock.notification.create).not.toHaveBeenCalled();
    expect(summary.matchesCreated).toBe(1);
    expect(summary.status).toBe("PARTIAL");
    expect(warnSpy).toHaveBeenCalledWith(
      "Discovery cooperative cancellation triggered",
      expect.objectContaining({
        source: "DEADLINE",
        phase: "notification",
        reason: "deadline_exceeded",
      })
    );
  });

  it("12. cleans up deadline timer and finalizes sanitized DiscoveryRun reliably via fake timers", async () => {
    vi.useFakeTimers();
    const baseTime = new Date("2026-12-20T00:00:00.000Z");
    vi.setSystemTime(baseTime);

    const adapterDeferred = makeDeferred<AdapterResult>();
    const signalSpy: AbortSignal[] = [];

    const runPromise = runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "SLOW_SRC",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async (ctx) => {
            if (ctx?.signal) signalSpy.push(ctx.signal);
            return adapterDeferred.promise;
          },
        },
      ],
      maxDurationMs: 1_000,
    });

    // Wait until adapter has started
    await vi.advanceTimersByTimeAsync(0);
    expect(signalSpy).toHaveLength(1);
    expect(signalSpy[0]?.aborted).toBe(false);

    // Advance clock past deadline timer
    await vi.advanceTimersByTimeAsync(1_000);
    expect(signalSpy[0]?.aborted).toBe(true);

    adapterDeferred.resolve({
      status: "ERROR",
      jobs: [],
      error: "Request cancelled",
    });

    const summary = await runPromise;
    expect(summary.status).toBe("FAILED");
    expect(prismaMock.discoveryRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errors: [
            expect.objectContaining({ source: "SLOW_SRC", message: "CANCELLED" }),
            expect.objectContaining({
              source: "DEADLINE",
              message: "Discovery deadline exceeded during adapters",
            }),
          ],
          finishedAt: expect.any(Date),
        }),
      })
    );
  });

  it("13. rejects NaN, Infinity, -Infinity deadlines and negative maxDurationMs before DB or timer calls", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const adapter: JobSourceAdapter = {
      name: "SRC_A",
      fetchJobs: async () => [],
      fetchJobsWithMeta: async () => ({ status: "OK", jobs: [] }),
    };

    const invalidCases = [
      { deadlineAt: Number.NaN },
      { deadlineAt: Number.POSITIVE_INFINITY },
      { deadlineAt: Number.NEGATIVE_INFINITY },
      { maxDurationMs: Number.NaN },
      { maxDurationMs: Number.POSITIVE_INFINITY },
      { maxDurationMs: Number.NEGATIVE_INFINITY },
      { maxDurationMs: -1 },
      { now: () => Number.MAX_VALUE, maxDurationMs: Number.MAX_VALUE },
    ];

    for (const bad of invalidCases) {
      await expect(
        runWorldwideDiscovery({
          triggeredBy: "MANUAL",
          adapters: [adapter],
          ...bad,
        })
      ).rejects.toThrow(RangeError);
    }

    expect(prismaMock.discoveryRun.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.discoveryRun.create).not.toHaveBeenCalled();
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    // Zero duration remains valid and cancels immediately without scheduling a timer
    const zeroSummary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [adapter],
      now: () => 1_000,
      maxDurationMs: 0,
    });
    expect(zeroSummary.status).toBe("FAILED");
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("14. clamps deadlines above 2_147_483_647 ms and reschedules cleanly without immediate abort", async () => {
    vi.useFakeTimers();
    const baseTime = new Date("2026-12-20T00:00:00.000Z");
    vi.setSystemTime(baseTime);

    const MAX_TIMEOUT_MS = 2_147_483_647;
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const adapterDeferred = makeDeferred<AdapterResult>();
    const signalSpy: AbortSignal[] = [];

    const runPromise = runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "LONG_WAIT",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async (ctx) => {
            if (ctx?.signal) signalSpy.push(ctx.signal);
            return adapterDeferred.promise;
          },
        },
      ],
      maxDurationMs: MAX_TIMEOUT_MS + 5_000,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(signalSpy).toHaveLength(1);
    expect(signalSpy[0]?.aborted).toBe(false);
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), MAX_TIMEOUT_MS);

    // After first max-int chunk, still not aborted and rescheduled for remaining 5s
    await vi.advanceTimersByTimeAsync(MAX_TIMEOUT_MS);
    expect(signalSpy[0]?.aborted).toBe(false);
    expect(setTimeoutSpy).toHaveBeenLastCalledWith(expect.any(Function), 5_000);

    // After remaining 5s, deadline triggers cleanly
    await vi.advanceTimersByTimeAsync(5_000);
    expect(signalSpy[0]?.aborted).toBe(true);

    adapterDeferred.resolve({
      status: "ERROR",
      jobs: [],
      error: "Request cancelled",
    });

    const summary = await runPromise;
    expect(summary.status).toBe("FAILED");
    expect(prismaMock.discoveryRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errors: expect.arrayContaining([
            expect.objectContaining({
              source: "DEADLINE",
              message: "Discovery deadline exceeded during adapters",
            }),
          ]),
        }),
      })
    );
  });

  it("15. cleans up deadline timer and external abort listener on normal completion and cancellation", async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    // Normal completion
    const normalController = new AbortController();
    const normalAddSpy = vi.spyOn(normalController.signal, "addEventListener");
    const normalRemoveSpy = vi.spyOn(normalController.signal, "removeEventListener");

    const okSummary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "FAST_OK",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => ({ status: "OK", jobs: [] }),
        },
      ],
      signal: normalController.signal,
      maxDurationMs: 60_000,
    });

    expect(okSummary.status).toBe("COMPLETED");
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(normalAddSpy).toHaveBeenCalledTimes(1);
    expect(normalRemoveSpy).toHaveBeenCalledTimes(1);

    // External cancellation while adapter is running
    clearTimeoutSpy.mockClear();
    const cancelController = new AbortController();
    const cancelAddSpy = vi.spyOn(cancelController.signal, "addEventListener");
    const cancelRemoveSpy = vi.spyOn(cancelController.signal, "removeEventListener");
    const deferred = makeDeferred<AdapterResult>();

    const cancelPromise = runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "SLOW_CANCEL",
          fetchJobs: async () => [],
          fetchJobsWithMeta: async () => deferred.promise,
        },
      ],
      signal: cancelController.signal,
      maxDurationMs: 60_000,
    });

    await vi.advanceTimersByTimeAsync(0);
    cancelController.abort();
    deferred.resolve({ status: "ERROR", jobs: [], error: "Request cancelled" });
    const cancelSummary = await cancelPromise;

    expect(cancelSummary.status).toBe("FAILED");
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(cancelAddSpy).toHaveBeenCalledTimes(1);
    expect(cancelRemoveSpy).toHaveBeenCalledTimes(1);
  });

  it("16. isolates an adapter rejecting after cancellation, preserves healthy results as PARTIAL, and emits no unhandled rejection", async () => {
    const controller = new AbortController();
    const rejectDeferred = makeDeferred<AdapterResult>();
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    try {
      const healthyAdapter: JobSourceAdapter = {
        name: "HEALTHY_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "OK",
          jobs: [makeJob("HEALTHY_SRC", "h-1")],
        }),
      };
      const failingAdapter: JobSourceAdapter = {
        name: "REJECTING_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => rejectDeferred.promise,
      };

      const runPromise = runWorldwideDiscovery({
        triggeredBy: "CRON",
        adapters: [healthyAdapter, failingAdapter],
        signal: controller.signal,
      });

      await new Promise((r) => setImmediate(r));
      controller.abort();
      rejectDeferred.reject(new Error("Adapter aborted violently"));

      const summary = await runPromise;
      await new Promise((r) => setImmediate(r));

      // Preserves backward-compatible candidate-based PARTIAL semantics even though
      // cancellation prevented persistence from starting (newJobs === 0).
      expect(summary.status).toBe("PARTIAL");
      expect(summary.jobsFound).toBe(1);
      expect(summary.newJobs).toBe(0);
      expect(summary.sourceStatuses.HEALTHY_SRC).toEqual({ status: "OK", count: 1 });
      expect(summary.sourceStatuses.REJECTING_SRC).toEqual({
        status: "ERROR",
        count: 0,
        error: "Adapter request failed (Error)",
      });
      expect(prismaMock.job.upsert).not.toHaveBeenCalled();
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("17. sanitizes fulfilled adapter outcome.error and boardErrors containing URLs/connection details while preserving safe categories", async () => {
    const rawSecretUrl = "https://internal-secret.example.com/token?key=secret-abc";
    const rawDbDetail = "postgresql://app:pw@db.internal:5432/prod SELECT * FROM secrets";

    const adapters: JobSourceAdapter[] = [
      {
        name: "NET_ERR_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "ERROR",
          jobs: [],
          error: `connect ECONNREFUSED ${rawSecretUrl} ${rawDbDetail}`,
        }),
      },
      {
        name: "HTTP_ERR_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "ERROR",
          jobs: [],
          error: `HTTP 503 from ${rawSecretUrl}`,
        }),
      },
      {
        name: "TIMEOUT_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "ERROR",
          jobs: [],
          error: `Request timed out calling ${rawSecretUrl}`,
        }),
      },
      {
        name: "JSON_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "ERROR",
          jobs: [],
          error: `Invalid JSON response from ${rawDbDetail}`,
        }),
      },
      {
        name: "CANCEL_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "ERROR",
          jobs: [],
          error: `Request cancelled ${rawSecretUrl}`,
        }),
      },
      {
        name: "BOARD_SRC",
        fetchJobs: async () => [],
        fetchJobsWithMeta: async () => ({
          status: "PARTIAL",
          jobs: [makeJob("BOARD_SRC", "b-1")],
          error: `bad-board: ${rawSecretUrl} ${rawDbDetail}`,
          boardErrors: [
            {
              board: "bad-board",
              kind: "NETWORK",
              message: `fetch failed ${rawSecretUrl} ${rawDbDetail}`,
            },
            {
              board: "https://evil.internal/path",
              kind: "HTTP_TRANSIENT",
              status: 502,
              message: `upstream ${rawDbDetail}`,
            },
          ],
        }),
      },
    ];

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters,
    });

    const persistedCall = (
      prismaMock.discoveryRun.updateMany.mock.calls as unknown as Array<
        [{ data?: { sourceStatuses?: unknown; errors?: unknown } }]
      >
    )[0]?.[0];
    const persisted = persistedCall?.data;
    const serialized = JSON.stringify({
      summary,
      persistedSourceStatuses: persisted?.sourceStatuses,
      persistedErrors: persisted?.errors,
    });

    expect(serialized).not.toContain("internal-secret.example.com");
    expect(serialized).not.toContain("secret-abc");
    expect(serialized).not.toContain("postgresql://");
    expect(serialized).not.toContain("db.internal");
    expect(serialized).not.toContain("SELECT * FROM secrets");
    expect(serialized).not.toContain("evil.internal");

    expect(summary.sourceStatuses.NET_ERR_SRC).toEqual({
      status: "ERROR",
      count: 0,
      error: "NETWORK",
    });
    expect(summary.sourceStatuses.HTTP_ERR_SRC).toEqual({
      status: "ERROR",
      count: 0,
      error: "HTTP 503",
    });
    expect(summary.sourceStatuses.TIMEOUT_SRC).toEqual({
      status: "ERROR",
      count: 0,
      error: "TIMEOUT",
    });
    expect(summary.sourceStatuses.JSON_SRC).toEqual({
      status: "ERROR",
      count: 0,
      error: "INVALID_JSON",
    });
    expect(summary.sourceStatuses.CANCEL_SRC).toEqual({
      status: "ERROR",
      count: 0,
      error: "CANCELLED",
    });
    expect(summary.sourceStatuses.BOARD_SRC).toEqual({
      status: "PARTIAL",
      count: 1,
      error: "bad-board: Network request failed; unknown: HTTP 502",
      boardErrors: [
        {
          board: "bad-board",
          kind: "NETWORK",
          message: "Network request failed",
        },
        {
          board: "unknown",
          kind: "HTTP_TRANSIENT",
          status: 502,
          message: "HTTP 502",
        },
      ],
    });
    expect(persisted?.sourceStatuses).toEqual(summary.sourceStatuses);
  });
});
