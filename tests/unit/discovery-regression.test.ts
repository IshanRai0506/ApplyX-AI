import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  DiscoveryAlreadyRunningError,
  runWorldwideDiscovery,
} from "@/services/discovery/engine";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import type { JobSourceAdapter } from "@/services/discovery/types";
import { buildMockTxFromPrisma, createMockLockStore } from "../helpers/mock-discovery-lock";

describe("Discovery engine regression (overlap lock, source isolation, staleness)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks overlapping discovery runs with an active unexpired lock", async () => {
    const lockStore = createMockLockStore();
    lockStore.setActiveLock("worldwide_discovery", "run-active", "owner-active", 180_000);
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );

    await expect(
      runWorldwideDiscovery({ triggeredBy: "CRON", adapters: [] })
    ).rejects.toBeInstanceOf(DiscoveryAlreadyRunningError);
  });

  it("sanitizes uncaught ENGINE errors, preserves accumulated errors, and avoids leaking custom names or raw messages", async () => {
    const lockStore = createMockLockStore();
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );
    const errorLogSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    vi.spyOn(prisma.discoveryRun, "create").mockResolvedValueOnce({
      id: "run-err-sanitize",
      triggeredBy: "CRON",
      status: "RUNNING",
      sourcesQueried: 1,
      jobsFound: 0,
      newJobs: 0,
      expiredRemoved: 0,
      matchesCreated: 0,
      sourceStatuses: null,
      errors: null,
      startedAt: new Date(),
      finishedAt: null,
    });

    const sensitivePrismaErr = new Error(
      "postgresql://admin:topsecret@db.internal/applyx SELECT * FROM profiles"
    );
    sensitivePrismaErr.name = "CUSTOM_LEAKED_PRISMA_NAME";
    vi.spyOn(prisma.job, "findMany").mockRejectedValueOnce(sensitivePrismaErr);
    const runUpdateSpy = vi
      .spyOn(prisma.discoveryRun, "updateMany")
      .mockResolvedValueOnce({ count: 1 });

    const failingAdapter: JobSourceAdapter = {
      name: "BROKEN_ADAPTER",
      fetchJobs: async () => {
        throw new Error("HTTP 503");
      },
    };

    await expect(
      runWorldwideDiscovery({ triggeredBy: "CRON", adapters: [failingAdapter] })
    ).rejects.toBe(sensitivePrismaErr);

    expect(runUpdateSpy).toHaveBeenCalledTimes(1);
    const persisted = runUpdateSpy.mock.calls[0]?.[0]?.data;
    expect(persisted).toBeDefined();
    expect(persisted!.status).toBe("FAILED");
    expect(persisted!.errors).toEqual([
      { source: "BROKEN_ADAPTER", message: "Adapter request failed (Error)" },
      { source: "ENGINE", message: "Discovery run failed unexpectedly (Error)" },
    ]);

    const serialized = JSON.stringify({
      persisted,
      logs: errorLogSpy.mock.calls,
    });
    expect(serialized).not.toContain("topsecret");
    expect(serialized).not.toContain("postgresql://");
    expect(serialized).not.toContain("CUSTOM_LEAKED_PRISMA_NAME");
  });

  it("logs finalization failures safely and preserves the original error without double-updating", async () => {
    const lockStore = createMockLockStore();
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );
    const errorLogSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    vi.spyOn(prisma.discoveryRun, "create").mockResolvedValueOnce({
      id: "run-finalize-fail",
      triggeredBy: "CRON",
      status: "RUNNING",
      sourcesQueried: 0,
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
    vi.spyOn(prisma.job, "updateMany").mockResolvedValueOnce({ count: 0 });
    vi.spyOn(prisma.profile, "findMany").mockResolvedValueOnce([]);

    const finalizeErr = new Error("DB secret finalize failure");
    finalizeErr.name = "PrismaClientKnownRequestError";
    const runUpdateSpy = vi
      .spyOn(prisma.discoveryRun, "updateMany")
      .mockRejectedValueOnce(finalizeErr);

    await expect(
      runWorldwideDiscovery({ triggeredBy: "CRON", adapters: [] })
    ).rejects.toBe(finalizeErr);

    // Must NOT attempt a second redundant update when finalization itself failed
    expect(runUpdateSpy).toHaveBeenCalledTimes(1);
    expect(errorLogSpy).toHaveBeenCalledWith("Discovery run failed", {
      source: "ENGINE",
      runId: "run-finalize-fail",
      errorType: "PrismaClientKnownRequestError",
      phase: "FINALIZE",
      reason: "Failed to finalize discovery run record",
    });
    expect(JSON.stringify(errorLogSpy.mock.calls)).not.toContain("DB secret finalize failure");
  });

  it("logs secondary FAILED-state persistence failure and rethrows the primary execution error", async () => {
    const lockStore = createMockLockStore();
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );
    const errorLogSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    vi.spyOn(prisma.discoveryRun, "create").mockResolvedValueOnce({
      id: "run-double-fail",
      triggeredBy: "CRON",
      status: "RUNNING",
      sourcesQueried: 0,
      jobsFound: 0,
      newJobs: 0,
      expiredRemoved: 0,
      matchesCreated: 0,
      sourceStatuses: null,
      errors: null,
      startedAt: new Date(),
      finishedAt: null,
    });

    const primaryErr = new Error("primary synthetic failure");
    const secondaryErr = new Error("secondary db secret failure");
    vi.spyOn(prisma.job, "findMany").mockRejectedValueOnce(primaryErr);
    vi.spyOn(prisma.discoveryRun, "updateMany").mockRejectedValueOnce(secondaryErr);

    await expect(
      runWorldwideDiscovery({ triggeredBy: "CRON", adapters: [] })
    ).rejects.toBe(primaryErr);

    expect(errorLogSpy).toHaveBeenCalledWith("Discovery run failed", {
      source: "ENGINE",
      runId: "run-double-fail",
      errorType: "Error",
      phase: "EXECUTE",
      reason: "Unexpected discovery execution error",
    });
    expect(errorLogSpy).toHaveBeenCalledWith(
      "Failed to persist FAILED discovery run state",
      {
        source: "ENGINE_FINALIZE",
        runId: "run-double-fail",
        errorType: "Error",
        reason: "Could not update discovery run status after execution failure",
      }
    );
    const serialized = JSON.stringify(errorLogSpy.mock.calls);
    expect(serialized).not.toContain("primary synthetic failure");
    expect(serialized).not.toContain("secondary db secret failure");
  });

  it("isolates failing adapters so healthy adapters still persist jobs and marks PARTIAL status", async () => {
    const lockStore = createMockLockStore();
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );
    vi.spyOn(prisma.discoveryRun, "create").mockResolvedValueOnce({
      id: "run-1",
      triggeredBy: "MANUAL",
      status: "RUNNING",
      sourcesQueried: 2,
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
    const upsertSpy = vi.spyOn(prisma.job, "upsert").mockResolvedValue({} as never);
    const updateManySpy = vi.spyOn(prisma.job, "updateMany").mockResolvedValueOnce({ count: 2 });
    vi.spyOn(prisma.profile, "findMany").mockResolvedValueOnce([]);
    const runUpdateSpy = vi
      .spyOn(prisma.discoveryRun, "updateMany")
      .mockResolvedValueOnce({ count: 1 });

    const failingAdapter: JobSourceAdapter = {
      name: "BROKEN_SOURCE",
      fetchJobs: async () => {
        throw new Error("HTTP 503 Upstream Down");
      },
    };
    const healthyAdapter: JobSourceAdapter = {
      name: "HEALTHY_SOURCE",
      fetchJobs: async () => [
        {
          title: "Platform Engineer",
          company: "Reliable Co",
          country: "Worldwide",
          city: null,
          location: "Remote",
          workMode: "REMOTE",
          employmentType: "FULL_TIME",
          experienceLevel: "MID",
          salaryRange: null,
          salaryMin: null,
          salaryMax: null,
          currency: "USD",
          requiredSkills: ["TypeScript"],
          preferredSkills: [],
          skills: ["TypeScript"],
          description: "Build reliable systems.",
          postedAt: new Date(),
          expiresAt: null,
          applicationUrl: "https://example.com/jobs/1",
          atsPlatform: "EXTERNAL",
          source: "HEALTHY_SOURCE",
          sourceId: "h-1",
        },
      ],
    };

    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [failingAdapter, healthyAdapter],
    });

    expect(summary.status).toBe("PARTIAL");
    expect(summary.jobsFound).toBe(1);
    expect(summary.newJobs).toBe(1);
    expect(summary.expiredRemoved).toBe(2);
    expect(summary.sourceStatuses.BROKEN_SOURCE?.status).toBe("ERROR");
    expect(summary.sourceStatuses.HEALTHY_SOURCE?.status).toBe("OK");
    expect(upsertSpy).toHaveBeenCalledTimes(1);

    // Verify 30-day staleness filter was included in updateMany
    const whereArg = updateManySpy.mock.calls[0]?.[0]?.where;
    expect(JSON.stringify(whereArg)).toContain("lastVerifiedAt");
    expect(runUpdateSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Extension manifest & security boundaries", () => {
  it("restricts extension host_permissions strictly to supported ATS portals", () => {
    const manifestPath = path.resolve(process.cwd(), "extension/manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      permissions: string[];
      host_permissions: string[];
    };

    expect(manifest.permissions).toEqual(["activeTab"]);
    expect(manifest.permissions).not.toContain("storage");
    expect(manifest.host_permissions).not.toContain("<all_urls>");
    expect(manifest.host_permissions).not.toContain("http://localhost:3000/*");
    expect(manifest.host_permissions).toEqual([
      "https://boards.greenhouse.io/*",
      "https://job-boards.greenhouse.io/*",
      "https://jobs.lever.co/*",
      "https://jobs.ashbyhq.com/*",
      "https://apply.workable.com/*",
      "https://apply-x-ai.vercel.app/*",
    ]);
  });
});
