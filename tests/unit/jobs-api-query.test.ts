import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockRequireApiUser = vi.hoisted(() => vi.fn());
const mockWithUserDb = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: mockWithUserDb,
}));

import { GET as getJobs } from "@/app/api/jobs/route";
import { jobFilterSchema } from "@/lib/validations/job";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

function makeDbJob(id: string, overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-10T00:00:00.000Z");
  return {
    id,
    userId: null,
    isPublic: true,
    title: "Software Engineer",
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
    currency: "INR",
    description: "0-1 years software engineering role",
    applicationUrl: "https://example.com/jobs/1",
    atsPlatform: "GREENHOUSE",
    source: "GREENHOUSE",
    sourceId: `acme:${id}`,
    externalId: null,
    skills: ["TypeScript"],
    requiredSkills: [],
    preferredSkills: [],
    postedAt: now,
    deadlineAt: null,
    expiresAt: null,
    lastVerifiedAt: now,
    isExpired: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function hasSavedByFilter(where: unknown, expectedUserId: string): boolean {
  const and = (where as { AND?: Array<Record<string, unknown>> })?.AND;
  if (!Array.isArray(and)) return false;
  return and.some((cond) => {
    const savedBy = cond.savedBy as { some?: { userId?: string } } | undefined;
    return savedBy?.some?.userId === expectedUserId;
  });
}

describe("Stage 7E-B — /api/jobs saved-job filtering & scoped auxiliary reads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });
  });

  it("validates saved=true, saved=false, and rejects invalid saved values", () => {
    expect(jobFilterSchema.parse({ saved: "true" }).saved).toBe(true);
    expect(jobFilterSchema.parse({ saved: "false" }).saved).toBe(false);
    expect(jobFilterSchema.parse({}).saved).toBeUndefined();
    expect(jobFilterSchema.safeParse({ saved: "invalid" }).success).toBe(false);
  });

  it("filters saved=true in DB before pagination/count, finding saved jobs beyond item 24 on page 1", async () => {
    const savedJob26 = makeDbJob("job-26", { title: "Saved Job Beyond 24" });

    const findManyMock = vi.fn().mockResolvedValue([savedJob26]);
    const countMock = vi.fn().mockResolvedValue(1);
    const savedFindManyMock = vi.fn().mockResolvedValue([{ jobId: "job-26" }]);
    const matchFindManyMock = vi.fn().mockResolvedValue([{ jobId: "job-26", overallScore: 91 }]);

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: countMock },
        savedJob: { findMany: savedFindManyMock },
        jobMatch: { findMany: matchFindManyMock },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(
      new NextRequest(`http://localhost/api/jobs?saved=true&page=1&limit=24&userId=${USER_B}`)
    );
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.jobs).toHaveLength(1);
    expect(json.jobs[0].id).toBe("job-26");
    expect(json.jobs[0].isSaved).toBe(true);
    expect(json.jobs[0].matchScore).toBe(91);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 24,
      total: 1,
      totalPages: 1,
      isCandidateWindowLimited: false,
    });

    // Both findMany and count use the exact same savedBy filter scoped to authenticated USER_A (ignoring query userId)
    const findWhere = findManyMock.mock.calls[0]?.[0]?.where;
    const countWhere = countMock.mock.calls[0]?.[0]?.where;
    expect(hasSavedByFilter(findWhere, USER_A)).toBe(true);
    expect(hasSavedByFilter(countWhere, USER_A)).toBe(true);
    expect(hasSavedByFilter(findWhere, USER_B)).toBe(false);

    // Auxiliary reads are scoped strictly to page jobIds and USER_A
    expect(savedFindManyMock).toHaveBeenCalledWith({
      where: { userId: USER_A, jobId: { in: ["job-26"] } },
      select: { jobId: true },
    });
    expect(matchFindManyMock).toHaveBeenCalledWith({
      where: { userId: USER_A, jobId: { in: ["job-26"] } },
      select: { jobId: true, overallScore: true },
    });
  });

  it("handles empty saved=true results cleanly and skips auxiliary queries when 0 jobs match", async () => {
    const findManyMock = vi.fn().mockResolvedValue([]);
    const countMock = vi.fn().mockResolvedValue(0);
    const savedFindManyMock = vi.fn();
    const matchFindManyMock = vi.fn();

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: countMock },
        savedJob: { findMany: savedFindManyMock },
        jobMatch: { findMany: matchFindManyMock },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?saved=true&page=1&limit=24"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs).toEqual([]);
    expect(json.pagination.total).toBe(0);
    expect(json.pagination.totalPages).toBe(1);
    expect(savedFindManyMock).not.toHaveBeenCalled();
    expect(matchFindManyMock).not.toHaveBeenCalled();
  });

  it("does not filter out unsaved jobs when saved=false", async () => {
    const job1 = makeDbJob("job-1");
    const job2 = makeDbJob("job-2");

    const findManyMock = vi.fn().mockResolvedValue([job1, job2]);
    const countMock = vi.fn().mockResolvedValue(2);
    const savedFindManyMock = vi.fn().mockResolvedValue([{ jobId: "job-1" }]);
    const matchFindManyMock = vi.fn().mockResolvedValue([]);

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: countMock },
        savedJob: { findMany: savedFindManyMock },
        jobMatch: { findMany: matchFindManyMock },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?saved=false&page=1&limit=24"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs).toHaveLength(2);
    expect(json.jobs[0].isSaved).toBe(true);
    expect(json.jobs[1].isSaved).toBe(false);

    const findWhere = findManyMock.mock.calls[0]?.[0]?.where;
    expect(hasSavedByFilter(findWhere, USER_A)).toBe(false);
    expect(savedFindManyMock).toHaveBeenCalledWith({
      where: { userId: USER_A, jobId: { in: ["job-1", "job-2"] } },
      select: { jobId: true },
    });
  });

  it("returns 400 for invalid saved parameter", async () => {
    const res = await getJobs(new NextRequest("http://localhost/api/jobs?saved=notabool"));
    expect(res.status).toBe(400);
    expect(mockWithUserDb).not.toHaveBeenCalled();
  });
});

describe("Stage 7E-C — India-First Default Discovery Behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });
  });

  it("includes both Indian and international jobs in default market (country omitted/empty/all) and orders India onsite/hybrid > India remote > Worldwide > Remote unknown > US-only, even when US job is fresher", async () => {
    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);

    const mockJobs = [
      makeDbJob("us-fresher-1d", {
        country: "USA",
        city: null,
        location: "Remote, US Only",
        workMode: "REMOTE",
        postedAt: oneDayAgo,
      }),
      makeDbJob("remote-unknown-1d", {
        country: null,
        city: null,
        location: "Remote",
        workMode: "REMOTE",
        postedAt: oneDayAgo,
      }),
      makeDbJob("worldwide-10d", {
        country: "Worldwide",
        city: null,
        location: "Remote - Worldwide",
        workMode: "REMOTE",
        postedAt: tenDaysAgo,
      }),
      makeDbJob("india-remote-10d", {
        country: "India",
        city: "Pune",
        location: "Remote, Pune, India",
        workMode: "REMOTE",
        postedAt: tenDaysAgo,
      }),
      makeDbJob("india-onsite-10d", {
        country: "India",
        city: "Bengaluru",
        location: "Bengaluru, India",
        workMode: "ONSITE",
        postedAt: tenDaysAgo,
      }),
    ];

    const findManyMock = vi.fn().mockResolvedValue(mockJobs);
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(mockJobs.length) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: {
          findMany: vi.fn().mockResolvedValue([
            { jobId: "us-fresher-1d", overallScore: 99 },
            { jobId: "india-onsite-10d", overallScore: 70 },
          ]),
        },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    for (const url of [
      "http://localhost/api/jobs?sort=best_match",
      "http://localhost/api/jobs?country=&sort=best_match",
      "http://localhost/api/jobs?country=all&sort=best_match",
    ]) {
      const res = await getJobs(new NextRequest(url));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.jobs.map((j: { id: string }) => j.id)).toEqual([
        "india-onsite-10d",
        "india-remote-10d",
        "worldwide-10d",
        "remote-unknown-1d",
        "us-fresher-1d",
      ]);
      expect(json.jobs.map((j: { indiaEligibilityTier: number }) => j.indiaEligibilityTier)).toEqual([
        0, 1, 2, 3, 4,
      ]);
    }
  });

  it("uses the 150-job candidate window for techOnly=false default-market best_match requests", async () => {
    const findManyMock = vi.fn().mockResolvedValue([makeDbJob("j1")]);
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(1) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(
      new NextRequest("http://localhost/api/jobs?techOnly=false&sort=best_match&page=2&limit=24")
    );
    expect(res.status).toBe(200);
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 150,
      })
    );
  });

  it("preserves explicit country=India exclusion of ambiguous and country-restricted jobs", async () => {
    const mockJobs = [
      makeDbJob("india-onsite", { country: "India", location: "Bengaluru, India", workMode: "ONSITE" }),
      makeDbJob("worldwide", { country: "Worldwide", location: "Remote Worldwide", workMode: "REMOTE" }),
      makeDbJob("remote-unknown", { country: null, location: "Remote", workMode: "REMOTE" }),
      makeDbJob("us-only", { country: "USA", location: "Remote, US Only", workMode: "REMOTE" }),
    ];

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: vi.fn().mockResolvedValue(mockJobs), count: vi.fn().mockResolvedValue(4) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?country=India&sort=best_match"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual(["india-onsite", "worldwide"]);
  });

  it("retains DB pagination behavior for explicit non-India country (USA) on non-best_match sorts", async () => {
    const usaJob = makeDbJob("usa-1", { country: "USA", city: "Austin", location: "Austin, TX" });
    const findManyMock = vi.fn().mockResolvedValue([usaJob]);

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(30) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(
      new NextRequest("http://localhost/api/jobs?country=USA&sort=newest&page=2&limit=12")
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual(["usa-1"]);
    expect(json.pagination).toEqual({
      page: 2,
      limit: 12,
      total: 30,
      totalPages: 3,
      isCandidateWindowLimited: false,
    });
    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: 12,
        take: 12,
      })
    );
  });

  it("composes saved=true cleanly with default-market India-first sorting", async () => {
    const savedUs = makeDbJob("saved-us", { country: "USA", location: "Remote, US Only", workMode: "REMOTE" });
    const savedIndia = makeDbJob("saved-india", { country: "India", location: "Mumbai, India", workMode: "ONSITE" });

    const findManyMock = vi.fn().mockResolvedValue([savedUs, savedIndia]);
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(2) },
        savedJob: { findMany: vi.fn().mockResolvedValue([{ jobId: "saved-us" }, { jobId: "saved-india" }]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?saved=true&sort=best_match"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual(["saved-india", "saved-us"]);
    expect(hasSavedByFilter(findManyMock.mock.calls[0]?.[0]?.where, USER_A)).toBe(true);
  });

  it("returns international jobs cleanly when no India-eligible jobs exist", async () => {
    const ukJob = makeDbJob("uk-1", { country: "UK", city: "London", location: "London, UK", workMode: "HYBRID" });
    const usJob = makeDbJob("us-1", { country: "USA", city: "New York", location: "New York, NY", workMode: "ONSITE" });

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: vi.fn().mockResolvedValue([ukJob, usJob]), count: vi.fn().mockResolvedValue(2) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?sort=best_match"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual(["uk-1", "us-1"]);
  });
});

describe("Stage 7E-D — Best-Match Ranking, Pagination & Deterministic Ordering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });
  });

  it("ranks explicit USA best_match across the 150-job candidate window before multi-page slicing with no duplicates", async () => {
    const now = new Date();
    const usaJobs = [
      makeDbJob("usa-low-1", { country: "USA", location: "Austin, TX", postedAt: now }),
      makeDbJob("usa-mid-2", { country: "USA", location: "New York, NY", postedAt: now }),
      makeDbJob("usa-top-3", { country: "USA", location: "San Francisco, CA", postedAt: now }),
      makeDbJob("usa-high-4", { country: "USA", location: "Seattle, WA", postedAt: now }),
      makeDbJob("usa-zero-5", { country: "USA", location: "Boston, MA", postedAt: now }),
    ];

    const findManyMock = vi.fn().mockResolvedValue(usaJobs);
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(5) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: {
          findMany: vi.fn().mockResolvedValue([
            { jobId: "usa-low-1", overallScore: 20 },
            { jobId: "usa-mid-2", overallScore: 55 },
            { jobId: "usa-top-3", overallScore: 95 },
            { jobId: "usa-high-4", overallScore: 80 },
          ]),
        },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const page1Res = await getJobs(
      new NextRequest("http://localhost/api/jobs?country=USA&techOnly=false&sort=best_match&page=1&limit=2")
    );
    const page2Res = await getJobs(
      new NextRequest("http://localhost/api/jobs?country=USA&techOnly=false&sort=best_match&page=2&limit=2")
    );
    const page3Res = await getJobs(
      new NextRequest("http://localhost/api/jobs?country=USA&techOnly=false&sort=best_match&page=3&limit=2")
    );

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 150,
      })
    );

    const p1 = await page1Res.json();
    const p2 = await page2Res.json();
    const p3 = await page3Res.json();

    expect(p1.jobs.map((j: { id: string }) => j.id)).toEqual(["usa-top-3", "usa-high-4"]);
    expect(p2.jobs.map((j: { id: string }) => j.id)).toEqual(["usa-mid-2", "usa-low-1"]);
    expect(p3.jobs.map((j: { id: string }) => j.id)).toEqual(["usa-zero-5"]);
    expect(p1.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 5,
      totalPages: 3,
      isCandidateWindowLimited: false,
    });

    const allIds = [...p1.jobs, ...p2.jobs, ...p3.jobs].map((j: { id: string }) => j.id);
    expect(new Set(allIds).size).toBe(5);
  });

  it("breaks equal eligibility/recency/matchScore ties deterministically by (postedAt ?? createdAt) desc, then id asc", async () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    const olderSameBucket = new Date("2026-12-16T12:00:00.000Z");
    const newerSameBucket = new Date("2026-12-17T12:00:00.000Z");

    // All three are India onsite (tier 0), within 7 days (recencyTier 0), and equal matchScore (80)
    const mockJobs = [
      makeDbJob("job-b", {
        postedAt: newerSameBucket,
        createdAt: now,
      }),
      makeDbJob("job-older", {
        postedAt: olderSameBucket,
        createdAt: now,
      }),
      makeDbJob("job-a", {
        postedAt: newerSameBucket,
        createdAt: now,
      }),
    ];

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: vi.fn().mockResolvedValue(mockJobs), count: vi.fn().mockResolvedValue(3) },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: {
          findMany: vi.fn().mockResolvedValue([
            { jobId: "job-b", overallScore: 80 },
            { jobId: "job-older", overallScore: 80 },
            { jobId: "job-a", overallScore: 80 },
          ]),
        },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?sort=best_match"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual([
      "job-a",
      "job-b",
      "job-older",
    ]);
  });

  it("includes secondary { id: 'asc' } database ordering for newest, salary, remote, and closing_soon modes", async () => {
    const cases: Array<[string, Record<string, string>]> = [
      ["newest", { createdAt: "desc" }],
      ["salary", { salaryMax: "desc" }],
      ["remote", { workMode: "asc" }],
      ["closing_soon", { deadlineAt: "asc" }],
    ];

    for (const [sortMode, expectedPrimary] of cases) {
      const findManyMock = vi.fn().mockResolvedValue([]);
      mockWithUserDb.mockImplementation(async (_uid, fn) =>
        fn({
          job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(0) },
          savedJob: { findMany: vi.fn().mockResolvedValue([]) },
          jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
          profile: { findUnique: vi.fn().mockResolvedValue(null) },
        })
      );

      const res = await getJobs(new NextRequest(`http://localhost/api/jobs?sort=${sortMode}`));
      expect(res.status).toBe(200);
      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [expectedPrimary, { id: "asc" }],
        })
      );
    }
  });
});

describe("Stage 7E-E — remoteScope Filtering & Candidate-Window Metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });
  });

  function buildScopeFixtureJobs() {
    return [
      makeDbJob("scope-worldwide", {
        country: "Worldwide",
        city: null,
        location: "Remote - Worldwide",
        workMode: "REMOTE",
      }),
      makeDbJob("scope-india-remote", {
        country: "India",
        city: "Bengaluru",
        location: "Remote, Bengaluru, India",
        workMode: "REMOTE",
      }),
      makeDbJob("scope-country-restricted", {
        country: "USA",
        city: null,
        location: "Remote, US Only",
        workMode: "REMOTE",
      }),
      makeDbJob("scope-remote-unknown", {
        country: null,
        city: null,
        location: "Remote",
        workMode: "REMOTE",
      }),
      makeDbJob("scope-onsite", {
        country: "India",
        city: "Mumbai",
        location: "Mumbai, India",
        workMode: "ONSITE",
      }),
    ];
  }

  it("filters accurately for all five valid remoteScope enum values", async () => {
    const scopeJobs = buildScopeFixtureJobs();
    const cases: Array<[string, string[]]> = [
      ["WORLDWIDE", ["scope-worldwide"]],
      ["INDIA_REMOTE", ["scope-india-remote"]],
      ["COUNTRY_RESTRICTED", ["scope-country-restricted"]],
      ["REMOTE_UNKNOWN", ["scope-remote-unknown"]],
      ["ONSITE_OR_HYBRID", ["scope-onsite"]],
    ];

    for (const [scope, expectedIds] of cases) {
      mockWithUserDb.mockImplementation(async (_uid, fn) =>
        fn({
          job: {
            findMany: vi.fn().mockResolvedValue(scopeJobs),
            count: vi.fn().mockResolvedValue(scopeJobs.length),
          },
          savedJob: { findMany: vi.fn().mockResolvedValue([]) },
          jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
          profile: { findUnique: vi.fn().mockResolvedValue(null) },
        })
      );

      const res = await getJobs(
        new NextRequest(`http://localhost/api/jobs?remoteScope=${scope}&sort=best_match`)
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.jobs.map((j: { id: string }) => j.id)).toEqual(expectedIds);
      expect(json.pagination.total).toBe(expectedIds.length);
      expect(json.pagination.isCandidateWindowLimited).toBe(false);
    }
  });

  it("returns HTTP 400 for invalid remoteScope values", async () => {
    const res = await getJobs(new NextRequest("http://localhost/api/jobs?remoteScope=ANYWHERE"));
    expect(res.status).toBe(400);
    expect(mockWithUserDb).not.toHaveBeenCalled();
  });

  it("composes remoteScope with country=India (excluding restricted/unknown) and default India-first market", async () => {
    const scopeJobs = buildScopeFixtureJobs();
    const setupMock = () =>
      mockWithUserDb.mockImplementation(async (_uid, fn) =>
        fn({
          job: {
            findMany: vi.fn().mockResolvedValue(scopeJobs),
            count: vi.fn().mockResolvedValue(scopeJobs.length),
          },
          savedJob: { findMany: vi.fn().mockResolvedValue([]) },
          jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
          profile: { findUnique: vi.fn().mockResolvedValue(null) },
        })
      );

    setupMock();
    const indiaWorldwide = await (
      await getJobs(new NextRequest("http://localhost/api/jobs?country=India&remoteScope=WORLDWIDE"))
    ).json();
    expect(indiaWorldwide.jobs.map((j: { id: string }) => j.id)).toEqual(["scope-worldwide"]);

    setupMock();
    const indiaRestricted = await (
      await getJobs(
        new NextRequest("http://localhost/api/jobs?country=India&remoteScope=COUNTRY_RESTRICTED")
      )
    ).json();
    expect(indiaRestricted.jobs).toEqual([]);
    expect(indiaRestricted.pagination.total).toBe(0);

    setupMock();
    const indiaUnknown = await (
      await getJobs(
        new NextRequest("http://localhost/api/jobs?country=India&remoteScope=REMOTE_UNKNOWN")
      )
    ).json();
    expect(indiaUnknown.jobs).toEqual([]);

    setupMock();
    const defaultUnknown = await (
      await getJobs(new NextRequest("http://localhost/api/jobs?remoteScope=REMOTE_UNKNOWN"))
    ).json();
    expect(defaultUnknown.jobs.map((j: { id: string }) => j.id)).toEqual(["scope-remote-unknown"]);
  });

  it("composes remoteScope with saved=true using authenticated user scoping", async () => {
    const scopeJobs = [
      makeDbJob("saved-ww", {
        country: "Worldwide",
        city: null,
        location: "Remote - Worldwide",
        workMode: "REMOTE",
      }),
    ];
    const findManyMock = vi.fn().mockResolvedValue(scopeJobs);

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: {
          findMany: findManyMock,
          count: vi.fn().mockResolvedValue(1),
        },
        savedJob: { findMany: vi.fn().mockResolvedValue([{ jobId: "saved-ww" }]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(
      new NextRequest(
        `http://localhost/api/jobs?saved=true&remoteScope=WORLDWIDE&userId=${USER_B}`
      )
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual(["saved-ww"]);
    expect(hasSavedByFilter(findManyMock.mock.calls[0]?.[0]?.where, USER_A)).toBe(true);
    expect(hasSavedByFilter(findManyMock.mock.calls[0]?.[0]?.where, USER_B)).toBe(false);
  });

  it("sets isCandidateWindowLimited=true when needsInMemoryFilter and DB total exceeds 150", async () => {
    const sample = [makeDbJob("j1")];
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: {
          findMany: vi.fn().mockResolvedValue(sample),
          count: vi.fn().mockResolvedValue(240),
        },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const limitedRes = await (
      await getJobs(new NextRequest("http://localhost/api/jobs?remoteScope=ONSITE_OR_HYBRID"))
    ).json();
    expect(limitedRes.pagination.isCandidateWindowLimited).toBe(true);

    const unlimitedRes = await (
      await getJobs(new NextRequest("http://localhost/api/jobs?sort=newest&techOnly=false"))
    ).json();
    expect(unlimitedRes.pagination.isCandidateWindowLimited).toBe(false);

    // Exact boundary: 150 candidates -> false, 151 candidates -> true
    mockWithUserDb.mockImplementationOnce(async (_uid, fn) =>
      fn({
        job: {
          findMany: vi.fn().mockResolvedValue(sample),
          count: vi.fn().mockResolvedValue(150),
        },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );
    const exact150Res = await (
      await getJobs(new NextRequest("http://localhost/api/jobs?remoteScope=ONSITE_OR_HYBRID"))
    ).json();
    expect(exact150Res.pagination.isCandidateWindowLimited).toBe(false);

    mockWithUserDb.mockImplementationOnce(async (_uid, fn) =>
      fn({
        job: {
          findMany: vi.fn().mockResolvedValue(sample),
          count: vi.fn().mockResolvedValue(151),
        },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );
    const exact151Res = await (
      await getJobs(new NextRequest("http://localhost/api/jobs?remoteScope=ONSITE_OR_HYBRID"))
    ).json();
    expect(exact151Res.pagination.isCandidateWindowLimited).toBe(true);
  });
});
