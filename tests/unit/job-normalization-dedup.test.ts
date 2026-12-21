import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeCanonicalJobKey,
  normalizeApplicationUrl,
  normalizeCompanyName,
  normalizeJobTitle,
  parseSalaryInfo,
} from "@/lib/jobs/normalization";
import { deduplicateJobs, runWorldwideDiscovery } from "@/services/discovery/engine";
import type { JobSourceAdapter, NormalizedJob } from "@/services/discovery/types";
import { prisma } from "@/lib/prisma";
import { buildMockTxFromPrisma, createMockLockStore } from "../helpers/mock-discovery-lock";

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
    requiredSkills: ["TypeScript"],
    preferredSkills: [],
    skills: ["TypeScript"],
    description: "Build scalable backend services with TypeScript and PostgreSQL.",
    postedAt: new Date("2026-12-15T00:00:00.000Z"),
    expiresAt: null,
    applicationUrl: "https://boards.greenhouse.io/acme/jobs/123",
    atsPlatform: "GREENHOUSE",
    source: "GREENHOUSE",
    sourceId: "acme:123",
    ...overrides,
  };
}

describe("Stage 7B — Company, title, URL & canonical identity normalization", () => {
  it("normalizes corporate suffixes without mangling distinct company names", () => {
    expect(normalizeCompanyName("Acme, Inc.")).toBe("acme");
    expect(normalizeCompanyName("Acme Corp.")).toBe("acme");
    expect(normalizeCompanyName("Infosys Pvt. Ltd.")).toBe("infosys");
    expect(normalizeCompanyName("Razorpay Software Private Limited")).toBe("razorpay software");
    expect(normalizeCompanyName("Stripe")).toBe("stripe");
  });

  it("normalizes punctuation in job titles while preserving seniority and role differences", () => {
    expect(normalizeJobTitle("Full-Stack Engineer (React & Node)")).toBe(
      "full stack engineer react and node"
    );
    expect(normalizeJobTitle("Senior Backend Engineer")).not.toBe(
      normalizeJobTitle("Junior Backend Engineer")
    );
    expect(normalizeJobTitle("Backend Engineer")).not.toBe(
      normalizeJobTitle("Frontend Engineer")
    );
  });

  it("strips tracking parameters and trailing slashes from application URLs", () => {
    expect(
      normalizeApplicationUrl(
        "https://jobs.lever.co/acme/abc-123/?utm_source=remotive&gh_src=xyz&ref=feed"
      )
    ).toBe("https://jobs.lever.co/acme/abc-123");
  });

  it("preserves identifying query params (gh_jid, jobId) deterministically while discarding tracking and transient params", () => {
    expect(normalizeApplicationUrl("https://company.com/careers?gh_jid=111")).not.toBe(
      normalizeApplicationUrl("https://company.com/careers?gh_jid=222")
    );
    expect(normalizeApplicationUrl("https://company.com/careers?jobId=111")).not.toBe(
      normalizeApplicationUrl("https://company.com/careers?jobId=222")
    );
    expect(
      normalizeApplicationUrl("https://company.com/careers?jobId=222&gh_jid=111")
    ).toBe(
      normalizeApplicationUrl("https://company.com/careers?gh_jid=111&jobId=222")
    );
    expect(
      normalizeApplicationUrl(
        "https://company.com/careers?gh_jid=111&utm_source=linkedin&ref=abc"
      )
    ).toBe("https://company.com/careers?gh_jid=111");
    expect(
      normalizeApplicationUrl("https://boards.greenhouse.io/acme/jobs/123/")
    ).toBe("https://boards.greenhouse.io/acme/jobs/123");
    expect(
      normalizeApplicationUrl("https://company.com/careers?sessionId=xyz&foo=bar")
    ).toBe(
      normalizeApplicationUrl("https://company.com/careers?sessionId=999")
    );
    expect(normalizeApplicationUrl("javascript:alert(1)")).toBeNull();
    // Case-sensitive identifying parameter values stay distinct; parameter-name casing normalizes
    expect(normalizeApplicationUrl("https://company.com/careers?jobId=AbC123")).not.toBe(
      normalizeApplicationUrl("https://company.com/careers?jobId=abc123")
    );
    expect(normalizeApplicationUrl("https://company.com/careers?JOBID=AbC123")).toBe(
      "https://company.com/careers?jobid=AbC123"
    );
    expect(
      normalizeApplicationUrl("https://company.com/careers?JobId=Z9&GH_JID=A1&utm_medium=cpc")
    ).toBe("https://company.com/careers?gh_jid=A1&jobid=Z9");
    // Leading/trailing whitespace in identifying parameter values is not silently trimmed
    expect(normalizeApplicationUrl("https://company.com/careers?jobId=%20AbC%20")).not.toBe(
      normalizeApplicationUrl("https://company.com/careers?jobId=AbC")
    );
  });

  it("produces identical canonical keys for same role/company/location across corporate suffix & city aliases", () => {
    const k1 = computeCanonicalJobKey({
      title: "Backend Engineer",
      company: "Acme, Inc.",
      location: "Bangalore, Karnataka, India",
      workMode: "ONSITE",
    });
    const k2 = computeCanonicalJobKey({
      title: "Backend Engineer",
      company: "Acme Corp",
      location: "Bengaluru, India",
      workMode: "ONSITE",
    });
    expect(k1).toBe(k2);
  });

  it("keeps different roles at the same company and different locations separate", () => {
    const base = makeJob();
    const diffRole = makeJob({ title: "Frontend Engineer", sourceId: "acme:124" });
    const diffCity = makeJob({
      city: "Hyderabad",
      location: "Hyderabad, India",
      sourceId: "acme:125",
    });

    expect(computeCanonicalJobKey(base)).not.toBe(computeCanonicalJobKey(diffRole));
    expect(computeCanonicalJobKey(base)).not.toBe(computeCanonicalJobKey(diffCity));
  });
});

describe("Stage 7B — Salary & currency normalization", () => {
  it("parses INR LPA, USD k-ranges, and EUR annual ranges accurately", () => {
    expect(parseSalaryInfo("6 - 10 LPA")).toEqual({
      salaryRange: "6 - 10 LPA",
      salaryMin: 600000,
      salaryMax: 1000000,
      currency: "INR",
    });
    expect(parseSalaryInfo("$80k - $120k")).toEqual({
      salaryRange: "$80k - $120k",
      salaryMin: 80000,
      salaryMax: 120000,
      currency: "USD",
    });
    expect(parseSalaryInfo("€60,000 - €75,000")).toEqual({
      salaryRange: "€60,000 - €75,000",
      salaryMin: 60000,
      salaryMax: 75000,
      currency: "EUR",
    });
  });

  it("never assumes a currency when none is provided", () => {
    expect(parseSalaryInfo(null)).toEqual({
      salaryRange: null,
      salaryMin: null,
      salaryMax: null,
      currency: null,
    });
    expect(parseSalaryInfo("80,000 - 100,000")).toEqual({
      salaryRange: "80,000 - 100,000",
      salaryMin: 80000,
      salaryMax: 100000,
      currency: null,
    });
  });

  it("does not mix hourly/monthly units into annual numeric salaryMin/salaryMax", () => {
    expect(parseSalaryInfo("$50/hr")).toEqual({
      salaryRange: "$50/hr",
      salaryMin: null,
      salaryMax: null,
      currency: "USD",
    });
    expect(parseSalaryInfo("₹40,000/month")).toEqual({
      salaryRange: "₹40,000/month",
      salaryMin: null,
      salaryMax: null,
      currency: "INR",
    });
  });

  it("rejects inverted or invalid numeric salary ranges", () => {
    expect(parseSalaryInfo("$150k - $80k")).toEqual({
      salaryRange: "$150k - $80k",
      salaryMin: null,
      salaryMax: null,
      currency: "USD",
    });
  });
});

describe("Stage 7B — Cross-source deduplication & freshness protection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deduplicates same source+sourceId and cross-source canonical/URL matches while keeping distinct roles & locations", () => {
    const j1 = makeJob({ source: "REMOTIVE", sourceId: "1" });
    const sameSource = makeJob({ source: "REMOTIVE", sourceId: "1" });
    const crossSource = makeJob({
      source: "GREENHOUSE",
      sourceId: "g-99",
      company: "Acme, Inc.",
      location: "Bangalore, India",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/123?utm_source=remotive",
    });
    const differentTitle = makeJob({
      source: "REMOTEOK",
      sourceId: "r-2",
      title: "Frontend Engineer",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/999",
    });
    const differentLocation = makeJob({
      source: "LEVER",
      sourceId: "l-3",
      city: "Pune",
      location: "Pune, India",
      applicationUrl: "https://jobs.lever.co/acme/pune-123",
    });

    const deduped = deduplicateJobs([j1, sameSource, crossSource, differentTitle, differentLocation]);
    expect(deduped).toHaveLength(3);
  });

  it("refreshes existing active public job on cross-source match without creating duplicates or breaking relations, and protects failed sources from expiration", async () => {
    const lockStore = createMockLockStore();
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(buildMockTxFromPrisma(prisma, lockStore))) as never
    );
    vi.spyOn(prisma.discoveryRun, "findFirst").mockResolvedValueOnce(null);
    vi.spyOn(prisma.discoveryRun, "create").mockResolvedValueOnce({
      id: "run-7b",
      triggeredBy: "CRON",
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

    // Existing active public job originally from REMOTIVE (metadata query, selective desc query; no eligible profiles -> recentPublicJobs skipped)
    vi.spyOn(prisma.job, "findMany")
      .mockResolvedValueOnce([
        {
          id: "existing-job-uuid-1",
          source: "REMOTIVE",
          sourceId: "rem-100",
          title: "Software Engineer",
          company: "Acme, Inc.",
          country: "India",
          city: "Bengaluru",
          location: "Bengaluru, India",
          workMode: "ONSITE",
          applicationUrl: "https://boards.greenhouse.io/acme/jobs/123",
        } as never,
      ])
      .mockResolvedValueOnce([
        {
          id: "existing-job-uuid-1",
          description: "Existing detailed backend role description covering TypeScript and PostgreSQL.",
        } as never,
      ]);

    const updateSpy = vi.spyOn(prisma.job, "update").mockResolvedValue({} as never);
    const upsertSpy = vi.spyOn(prisma.job, "upsert").mockResolvedValue({} as never);
    const expireSpy = vi.spyOn(prisma.job, "updateMany").mockResolvedValueOnce({ count: 0 });
    vi.spyOn(prisma.profile, "findMany").mockResolvedValueOnce([]);
    vi.spyOn(prisma.discoveryRun, "updateMany").mockResolvedValueOnce({ count: 1 });

    const greenhouseAdapterMock: JobSourceAdapter = {
      name: "GREENHOUSE",
      fetchJobs: async () => [
        makeJob({
          source: "GREENHOUSE",
          sourceId: "acme:123",
          company: "Acme Corp",
          location: "Bangalore, India",
          salaryRange: "10 - 14 LPA",
          salaryMin: 1000000,
          salaryMax: 1400000,
          currency: "INR",
        }),
      ],
    };
    const failingAdapterMock: JobSourceAdapter = {
      name: "REMOTEOK",
      fetchJobs: async () => {
        throw new Error("HTTP 502");
      },
    };

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [greenhouseAdapterMock, failingAdapterMock],
    });

    expect(summary.status).toBe("PARTIAL");
    expect(summary.newJobs).toBe(0);
    // Existing Job row refreshed by ID (preserving JobMatch & Application foreign keys and original source)
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "existing-job-uuid-1" },
        data: expect.objectContaining({
          isExpired: false,
          salaryMin: 1000000,
          salaryMax: 1400000,
          currency: "INR",
        }),
      })
    );
    expect(upsertSpy).not.toHaveBeenCalled();

    // Failed source REMOTEOK must be excluded from stale expiration
    expect(expireSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            expect.objectContaining({
              source: { notIn: ["REMOTEOK"] },
            }),
          ]),
        }),
      })
    );
  });
});
