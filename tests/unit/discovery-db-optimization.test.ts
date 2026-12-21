import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NormalizedJob } from "@/services/discovery/types";
import { createMockLockSqlHandlers, createMockLockStore } from "../helpers/mock-discovery-lock";

const lockStore = createMockLockStore();
const lockSql = createMockLockSqlHandlers(lockStore);

const prismaMock = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
  job: {
    findMany: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    updateMany: vi.fn(),
  },
  discoveryRun: {
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  profile: {
    findMany: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: prismaMock,
  withUserDb: vi.fn(),
  withUserDbFenced: vi.fn(),
}));

import { runWorldwideDiscovery } from "@/services/discovery/engine";
import { logger } from "@/lib/logger";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeJob(overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    title: "Software Engineer",
    company: "Acme Corp",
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
    description:
      "Build reliable backend services and APIs in Bengaluru using TypeScript, Node.js, and PostgreSQL.",
    postedAt: new Date("2026-12-10T00:00:00.000Z"),
    expiresAt: null,
    applicationUrl: "https://example.com/jobs/1",
    atsPlatform: "GREENHOUSE",
    source: "GREENHOUSE",
    sourceId: "acme:1",
    ...overrides,
  };
}

describe("Stage 7F-C — Database Query & Write Optimization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lockStore.reset();
    prismaMock.$queryRaw.mockImplementation(lockSql.$queryRaw);
    prismaMock.$executeRaw.mockImplementation(lockSql.$executeRaw);
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock)
    );
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-7fc" });
    prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-7fc" });
    prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.profile.findMany.mockResolvedValue([]);
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.update.mockResolvedValue({});
    prismaMock.job.upsert.mockImplementation(async (args) => ({
      id: `upserted-${args.where.source_sourceId.sourceId}`,
    }));
  });

  it("omits description from initial 2,000-row query and skips selective description query when no qualifying cross-source matches exist", async () => {
    prismaMock.job.findMany
      .mockResolvedValueOnce([
        {
          id: "existing-short-cs",
          source: "LEVER",
          sourceId: "lv:1",
          title: "Backend Engineer",
          company: "ShortCo",
          country: "India",
          city: "Pune",
          location: "Pune, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/shortco/1",
        },
      ]); // No eligible profiles -> recentPublicJobs skipped

    await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [
            makeJob({
              title: "Backend Engineer",
              company: "ShortCo",
              city: "Pune",
              location: "Pune, India",
              applicationUrl: "https://example.com/shortco/1",
              sourceId: "gh:short-1",
              description: "Too short", // < 40 chars
            }),
            makeJob({
              title: "Brand New Role",
              company: "NewCo",
              sourceId: "gh:new-2",
              applicationUrl: "https://example.com/newco/2",
            }),
          ],
        },
      ],
    });

    // Call 0: existingPublicJobs omits description and keeps take: 2000 + lastVerifiedAt desc
    const initialQuery = prismaMock.job.findMany.mock.calls[0]?.[0];
    expect(initialQuery.take).toBe(2000);
    expect(initialQuery.orderBy).toEqual({ lastVerifiedAt: "desc" });
    expect(initialQuery.select).not.toHaveProperty("description");

    // Only 1 findMany call total: existingPublicJobs (NO selective description query, and recentPublicJobs skipped when no profiles match)
    expect(prismaMock.job.findMany).toHaveBeenCalledTimes(1);

    // Refresh-only cross-source match batched into one updateMany
    const refreshCall = prismaMock.job.updateMany.mock.calls.find(
      (c) => Array.isArray(c[0]?.where?.id?.in)
    );
    expect(refreshCall?.[0]?.where?.id?.in).toEqual(["existing-short-cs"]);
    expect(refreshCall?.[0]?.data).toMatchObject({ isExpired: false });
    expect(refreshCall?.[0]?.data?.lastVerifiedAt).toBeInstanceOf(Date);
    expect(prismaMock.job.update).not.toHaveBeenCalled();
  });

  it("executes exactly one selective description query and upgrades incomplete (<80 chars) while preserving rich descriptions", async () => {
    prismaMock.job.findMany
      .mockResolvedValueOnce([
        {
          id: "cs-incomplete",
          source: "WORKABLE",
          sourceId: "wk:1",
          title: "Backend Engineer",
          company: "IncCo",
          country: "India",
          city: "Bengaluru",
          location: "Bengaluru, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/inc/1",
        },
        {
          id: "cs-rich",
          source: "WORKABLE",
          sourceId: "wk:2",
          title: "Frontend Engineer",
          company: "RichCo",
          country: "India",
          city: "Mumbai",
          location: "Mumbai, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/rich/2",
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "cs-incomplete",
          description: "Brief summary only.", // < 80 chars
        },
        {
          id: "cs-rich",
          description:
            "Comprehensive existing description covering React, TypeScript, accessibility, performance profiling, testing, and design systems.",
        },
      ]); // No eligible profiles -> recentPublicJobs skipped

    const longIncoming =
      "We are hiring a Backend Engineer in Bengaluru to design scalable distributed systems, PostgreSQL schemas, and resilient Node.js microservices.";

    await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [
            makeJob({
              title: "Backend Engineer",
              company: "IncCo",
              sourceId: "gh:inc-1",
              applicationUrl: "https://example.com/inc/1",
              description: longIncoming,
            }),
            makeJob({
              title: "Frontend Engineer",
              company: "RichCo",
              city: "Mumbai",
              location: "Mumbai, India",
              sourceId: "gh:rich-2",
              applicationUrl: "https://example.com/rich/2",
              description:
                "Alternative description that is valid length (>40 chars) but shorter than the existing rich description.",
            }),
          ],
        },
      ],
    });

    expect(prismaMock.job.findMany).toHaveBeenCalledTimes(2);
    const descQuery = prismaMock.job.findMany.mock.calls[1]?.[0];
    expect(descQuery).toEqual({
      where: { id: { in: ["cs-incomplete", "cs-rich"] } },
      select: { id: true, description: true },
    });

    // Incomplete upgraded via update; rich preserved via refresh-only updateMany (no overlap)
    expect(prismaMock.job.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.job.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "cs-incomplete" },
        data: expect.objectContaining({ description: longIncoming }),
      })
    );
    const refreshCall = prismaMock.job.updateMany.mock.calls.find(
      (c) => Array.isArray(c[0]?.where?.id?.in)
    );
    expect(refreshCall?.[0]?.where?.id?.in).toEqual(["cs-rich"]);
  });

  it("disables description enrichment safely if selective description query fails while continuing salary/freshness updates", async () => {
    const warnSpy = vi.spyOn(logger, "warn");
    prismaMock.job.findMany
      .mockResolvedValueOnce([
        {
          id: "cs-fail-desc",
          source: "LEVER",
          sourceId: "lv:fail",
          title: "Backend Engineer",
          company: "SafeCo",
          country: "India",
          city: "Bengaluru",
          location: "Bengaluru, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/safe/1",
        },
        {
          id: "cs-fail-refresh",
          source: "LEVER",
          sourceId: "lv:ref",
          title: "Data Engineer",
          company: "RefCo",
          country: "India",
          city: "Pune",
          location: "Pune, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/ref/2",
        },
      ])
      .mockRejectedValueOnce(
        new Error("postgresql://app:fake@db.internal/prod SELECT description FROM jobs")
      ); // No eligible profiles -> recentPublicJobs skipped

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [
            makeJob({
              title: "Backend Engineer",
              company: "SafeCo",
              sourceId: "gh:safe-1",
              applicationUrl: "https://example.com/safe/1",
              salaryRange: "10 - 14 LPA",
              salaryMin: 1000000,
              salaryMax: 1400000,
              currency: "INR",
              description:
                "Long incoming description that must NOT overwrite an unknown existing description when lookup fails.",
            }),
            makeJob({
              title: "Data Engineer",
              company: "RefCo",
              city: "Pune",
              location: "Pune, India",
              sourceId: "gh:ref-2",
              applicationUrl: "https://example.com/ref/2",
              description:
                "Another long description whose target ID must only receive freshness refresh.",
            }),
          ],
        },
      ],
    });

    // Salary update proceeds WITHOUT description
    expect(prismaMock.job.update).toHaveBeenCalledTimes(1);
    const updateData = prismaMock.job.update.mock.calls[0]?.[0]?.data;
    expect(updateData).not.toHaveProperty("description");
    expect(updateData).toMatchObject({ salaryRange: "10 - 14 LPA" });

    // Refresh-only ID still refreshed via updateMany
    const refreshCall = prismaMock.job.updateMany.mock.calls.find(
      (c) => Array.isArray(c[0]?.where?.id?.in)
    );
    expect(refreshCall?.[0]?.where?.id?.in).toEqual(["cs-fail-refresh"]);

    // Failure recorded in DiscoveryRun errors with sanitized message and status becomes PARTIAL
    expect(summary.status).toBe("PARTIAL");
    const finalUpdate = prismaMock.discoveryRun.updateMany.mock.calls[0]?.[0]?.data;
    expect(finalUpdate.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "DESCRIPTION_LOOKUP",
          message: "Selective description lookup failed (Error)",
        }),
      ])
    );
    expect(JSON.stringify(finalUpdate.errors)).not.toContain("postgresql://");
    expect(JSON.stringify(finalUpdate.errors)).not.toContain("SELECT description FROM jobs");
    const descWarn = warnSpy.mock.calls.find(
      (c) =>
        c[0] ===
        "Selective description lookup failed; disabling description enrichment for this run"
    );
    expect(descWarn?.[1]).toEqual({
      source: "DESCRIPTION_LOOKUP",
      errorType: "Error",
      candidateCount: 2,
      reason: "Database description lookup failed",
    });
    expect(JSON.stringify(descWarn)).not.toContain("postgresql://");
    expect(JSON.stringify(descWarn)).not.toContain("SELECT description FROM jobs");
  });

  it("batches multiple refresh-only cross-source matches into one updateMany and falls back with isolation on failure", async () => {
    prismaMock.job.findMany
      .mockResolvedValueOnce([
        {
          id: "rf-1",
          source: "LEVER",
          sourceId: "lv:1",
          title: "Role 1",
          company: "Co1",
          country: "India",
          city: "Bengaluru",
          location: "Bengaluru, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/r/1",
        },
        {
          id: "rf-2",
          source: "LEVER",
          sourceId: "lv:2",
          title: "Role 2",
          company: "Co2",
          country: "India",
          city: "Pune",
          location: "Pune, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/r/2",
        },
      ]); // No eligible profiles -> short incoming skips desc query & recentPublicJobs skipped

    // Bulk refresh fails; expiry updateMany succeeds
    prismaMock.job.updateMany
      .mockRejectedValueOnce(
        new Error("postgresql://app:fake@db.internal/prod UPDATE public.jobs failed")
      )
      .mockResolvedValueOnce({ count: 0 });

    // Fallback: rf-1 fails individually with a custom Error.name, rf-2 succeeds
    const warnSpy = vi.spyOn(logger, "warn");
    const customErr = new Error("Row lock error on rf-1");
    customErr.name = "SELECT_SECRET_TOKEN_CUSTOM_ERROR";
    prismaMock.job.update
      .mockRejectedValueOnce(customErr)
      .mockResolvedValueOnce({});

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [
            makeJob({
              title: "Role 1",
              company: "Co1",
              sourceId: "gh:1",
              applicationUrl: "https://example.com/r/1",
              description: "Short",
            }),
            makeJob({
              title: "Role 2",
              company: "Co2",
              city: "Pune",
              location: "Pune, India",
              sourceId: "gh:2",
              applicationUrl: "https://example.com/r/2",
              description: "Short",
            }),
          ],
        },
      ],
    });

    expect(prismaMock.job.update).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledWith(
      "Individual refresh fallback update failed",
      {
        source: "REFRESH_ITEM",
        jobId: "rf-1",
        errorType: "Error",
        reason: "Database refresh update failed",
      }
    );
    const refreshItemWarn = warnSpy.mock.calls.find(
      (c) => c[0] === "Individual refresh fallback update failed"
    );
    expect(JSON.stringify(refreshItemWarn)).not.toContain("Row lock error on rf-1");
    expect(JSON.stringify(refreshItemWarn)).not.toContain(
      "SELECT_SECRET_TOKEN_CUSTOM_ERROR"
    );
    expect(summary.status).toBe("PARTIAL");
    const finalErrors = prismaMock.discoveryRun.updateMany.mock.calls[0]?.[0]?.data?.errors;
    expect(finalErrors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "REFRESH_BATCH",
          message: "Bulk refresh update failed (Error)",
        }),
        expect.objectContaining({
          source: "REFRESH_ITEM",
          message: "Individual refresh update failed (Error)",
        }),
      ])
    );
    const serializedErrors = JSON.stringify(finalErrors);
    expect(serializedErrors).not.toContain("postgresql://");
    expect(serializedErrors).not.toContain("UPDATE public.jobs");
    expect(serializedErrors).not.toContain("Row lock error on rf-1");
    expect(serializedErrors).not.toContain("SELECT_SECRET_TOKEN_CUSTOM_ERROR");
    const batchWarn = warnSpy.mock.calls.find(
      (c) =>
        c[0] ===
        "Bulk refresh updateMany failed; falling back to bounded individual updates"
    );
    expect(batchWarn?.[1]).toEqual({
      source: "REFRESH_BATCH",
      errorType: "Error",
      count: 2,
      reason: "Database bulk refresh update failed",
    });
    expect(JSON.stringify(batchWarn)).not.toContain("postgresql://");
    expect(JSON.stringify(batchWarn)).not.toContain("UPDATE public.jobs");
  });

  it("caps concurrent persistence writes at PERSIST_CONCURRENCY=4 and isolates individual write failures", async () => {
    prismaMock.job.findMany.mockResolvedValueOnce([]); // existingPublicJobs (no eligible profiles -> recentPublicJobs skipped)

    const jobs = Array.from({ length: 8 }, (_, i) =>
      makeJob({
        title: `Unique Role ${i + 1}`,
        company: `Company ${i + 1}`,
        sourceId: `gh:${i + 1}`,
        applicationUrl: `https://example.com/unique/${i + 1}`,
      })
    );

    const deferreds = new Map<string, Deferred<{ id: string }>>();
    let active = 0;
    let maxActive = 0;

    prismaMock.job.upsert.mockImplementation(async (args) => {
      const id = args.where.source_sourceId.sourceId as string;
      active += 1;
      maxActive = Math.max(maxActive, active);
      const d = createDeferred<{ id: string }>();
      deferreds.set(id, d);
      try {
        return await d.promise;
      } finally {
        active -= 1;
      }
    });

    const runPromise = runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [{ name: "GREENHOUSE", fetchJobs: async () => jobs }],
    });

    // Wait until initial worker pool fills
    for (let i = 0; i < 50 && deferreds.size < 4; i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(active).toBe(4);
    expect(maxActive).toBe(4);

    // Reject gh:2 to verify per-job failure isolation while remaining jobs finish
    while (deferreds.size < 8) {
      for (const [key, d] of deferreds) {
        if (key === "gh:2") {
          d.reject(new Error("Simulated constraint failure"));
        } else {
          d.resolve({ id: `row-${key}` });
        }
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    for (const [key, d] of deferreds) {
      if (key === "gh:2") {
        d.reject(new Error("Simulated constraint failure"));
      } else {
        d.resolve({ id: `row-${key}` });
      }
    }

    const summary = await runPromise;
    expect(maxActive).toBe(4);
    expect(prismaMock.job.upsert).toHaveBeenCalledTimes(8);
    expect(summary.newJobs).toBe(7); // 8 - 1 failed write
  });

  it("protects partial/failed adapters from stale expiry alongside batched refresh", async () => {
    prismaMock.job.findMany.mockResolvedValueOnce([]); // existingPublicJobs

    await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "GOOD_SRC",
          fetchJobsWithMeta: async () => ({ status: "OK", jobs: [] }),
          fetchJobs: async () => [],
        },
        {
          name: "PARTIAL_SRC",
          fetchJobsWithMeta: async () => ({
            status: "PARTIAL",
            jobs: [],
            error: "one board failed",
          }),
          fetchJobs: async () => [],
        },
      ],
    });

    const expiryCall = prismaMock.job.updateMany.mock.calls[0]?.[0];
    expect(expiryCall?.where?.OR?.[1]?.source?.notIn).toEqual(["PARTIAL_SRC"]);
  });

  it("merges two cross-source matches targeting the same existing ID via different keys deterministically into one update", async () => {
    const existingRow = {
      id: "shared-existing-id",
      source: "REMOTIVE",
      sourceId: "rem:shared",
      title: "Backend Engineer",
      company: "Acme Corp",
      country: "India",
      city: "Bengaluru",
      location: "Bengaluru, India",
      workMode: "ONSITE",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/500",
    };

    const shorterDescWithSalary = makeJob({
      title: "Backend Engineer",
      company: "Acme Corp",
      city: "Bengaluru",
      location: "Bengaluru, India",
      source: "GREENHOUSE",
      sourceId: "gh:500",
      // Matches via canonicalKey (different URL)
      applicationUrl: "https://other.example.com/acme/500",
      description: "Shorter valid description with forty plus characters for Acme backend.",
      salaryRange: "10 - 14 LPA",
      salaryMin: 1000000,
      salaryMax: 1400000,
      currency: "INR",
    });

    const richerDescNoSalary = makeJob({
      title: "Backend Engineer",
      company: "Different Legal Name",
      city: "Hyderabad",
      location: "Hyderabad, India",
      source: "LEVER",
      sourceId: "lv:500",
      // Matches via urlTitleKey (same URL + title, different canonicalKey)
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/500",
      description:
        "Comprehensive backend role description covering 0-1 years experience in Node.js, PostgreSQL, distributed APIs, observability, and automated testing.",
      salaryRange: null,
      salaryMin: null,
      salaryMax: null,
      currency: null,
    });

    // Run in BOTH input orders and assert identical single update payload
    for (const orderedBatch of [
      [shorterDescWithSalary, richerDescNoSalary],
      [richerDescNoSalary, shorterDescWithSalary],
    ]) {
      vi.clearAllMocks();
      prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
      prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-merge" });
      prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-merge" });
      prismaMock.profile.findMany.mockResolvedValue([]);
      prismaMock.job.update.mockResolvedValue({});
      prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
      prismaMock.job.findMany
        .mockResolvedValueOnce([existingRow])
        .mockResolvedValueOnce([{ id: "shared-existing-id", description: "" }]);

      await runWorldwideDiscovery({
        triggeredBy: "MANUAL",
        adapters: [{ name: "MULTI", fetchJobs: async () => orderedBatch }],
      });

      expect(prismaMock.job.update).toHaveBeenCalledTimes(1);
      const call = prismaMock.job.update.mock.calls[0]?.[0];
      expect(call.where).toEqual({ id: "shared-existing-id" });
      expect(call.data.description).toBe(richerDescNoSalary.description);
      expect(call.data.experienceLevel).toBe("ENTRY");
      expect(call.data.salaryRange).toBe("10 - 14 LPA");
      expect(call.data.salaryMin).toBe(1000000);
      expect(call.data.salaryMax).toBe(1400000);
      expect(call.data.currency).toBe("INR");

      // Must NOT also enter refresh-only updateMany
      const refreshBatch = prismaMock.job.updateMany.mock.calls.find(
        (c) => Array.isArray(c[0]?.where?.id?.in)
      );
      expect(refreshBatch).toBeUndefined();
    }
  });

  it("records individual ENRICH_UPDATE and JOB_UPSERT failures in DiscoveryRun errors while continuing remaining writes", async () => {
    const warnSpy = vi.spyOn(logger, "warn");
    prismaMock.job.findMany
      .mockResolvedValueOnce([
        {
          id: "cs-err-id",
          source: "REMOTIVE",
          sourceId: "rem:1",
          title: "Backend Engineer",
          company: "ErrCo",
          country: "India",
          city: "Bengaluru",
          location: "Bengaluru, India",
          workMode: "ONSITE",
          applicationUrl: "https://example.com/err/1",
        },
      ])
      .mockResolvedValueOnce([{ id: "cs-err-id", description: "" }]); // No eligible profiles -> recentPublicJobs skipped

    prismaMock.job.update.mockRejectedValueOnce(
      new Error("postgresql://app:fake@db.internal/prod UPDATE jobs enrich failed")
    );
    prismaMock.job.upsert
      .mockRejectedValueOnce(
        new Error("INSERT INTO public.jobs violated constraint jobs_pkey")
      )
      .mockResolvedValueOnce({ id: "ok-new-id" });

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [
            makeJob({
              title: "Backend Engineer",
              company: "ErrCo",
              sourceId: "gh:cs-err",
              applicationUrl: "https://example.com/err/1",
            }),
            makeJob({
              title: "Fail Insert Role",
              company: "FailInsertCo",
              sourceId: "gh:upsert-fail",
              applicationUrl: "https://example.com/upsert-fail",
            }),
            makeJob({
              title: "Good Insert Role",
              company: "GoodInsertCo",
              sourceId: "gh:upsert-ok",
              applicationUrl: "https://example.com/upsert-ok",
            }),
          ],
        },
      ],
    });

    expect(summary.newJobs).toBe(1); // Only gh:upsert-ok counted
    expect(summary.status).toBe("PARTIAL");
    const finalErrors = prismaMock.discoveryRun.updateMany.mock.calls[0]?.[0]?.data?.errors;
    expect(finalErrors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "ENRICH_UPDATE",
          message: "cs-err-id: Database persistence failed (Error)",
        }),
        expect.objectContaining({
          source: "JOB_UPSERT",
          message: "GREENHOUSE:gh:upsert-fail: Database persistence failed (Error)",
        }),
      ])
    );
    const serializedErrors = JSON.stringify(finalErrors);
    expect(serializedErrors).not.toContain("postgresql://");
    expect(serializedErrors).not.toContain("UPDATE jobs enrich");
    expect(serializedErrors).not.toContain("INSERT INTO public.jobs");
    const persistWarns = warnSpy.mock.calls.filter(
      (c) => c[0] === "Discovery job persistence failed"
    );
    expect(persistWarns).toHaveLength(2);
    expect(JSON.stringify(persistWarns)).not.toContain("postgresql://");
    expect(JSON.stringify(persistWarns)).not.toContain("INSERT INTO public.jobs");
  });
});
