import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { runWorldwideDiscovery } from "@/services/discovery/engine";
import { prisma } from "@/lib/prisma";
import type { JobSourceAdapter } from "@/services/discovery/types";

describe("Discovery engine regression (overlap lock, source isolation, staleness)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks overlapping discovery runs started within the last 10 minutes", async () => {
    vi.spyOn(prisma.discoveryRun, "findFirst").mockResolvedValueOnce({
      id: "run-active",
      triggeredBy: "CRON",
      status: "RUNNING",
      sourcesQueried: 8,
      jobsFound: 0,
      newJobs: 0,
      expiredRemoved: 0,
      matchesCreated: 0,
      sourceStatuses: null,
      errors: null,
      startedAt: new Date(),
      finishedAt: null,
    });

    await expect(
      runWorldwideDiscovery({ triggeredBy: "CRON", adapters: [] })
    ).rejects.toThrow("already in progress");
  });

  it("isolates failing adapters so healthy adapters still persist jobs and marks PARTIAL status", async () => {
    vi.spyOn(prisma.discoveryRun, "findFirst").mockResolvedValueOnce(null);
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

    vi.spyOn(prisma.job, "findMany").mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const upsertSpy = vi.spyOn(prisma.job, "upsert").mockResolvedValue({} as never);
    const updateManySpy = vi.spyOn(prisma.job, "updateMany").mockResolvedValueOnce({ count: 2 });
    vi.spyOn(prisma.profile, "findMany").mockResolvedValueOnce([]);
    const runUpdateSpy = vi.spyOn(prisma.discoveryRun, "update").mockResolvedValueOnce({} as never);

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

    expect(manifest.permissions).toEqual(["activeTab", "storage"]);
    expect(manifest.host_permissions).not.toContain("<all_urls>");
    expect(manifest.host_permissions).toEqual([
      "https://boards.greenhouse.io/*",
      "https://jobs.lever.co/*",
      "https://jobs.ashbyhq.com/*",
      "https://apply.workable.com/*",
      "https://apply-x-ai.vercel.app/*",
      "http://localhost:3000/*",
    ]);
  });
});
