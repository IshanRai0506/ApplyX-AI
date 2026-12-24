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
    remoteScope: "ONSITE_OR_HYBRID",
    jobCategory: "SOFTWARE_ENGINEERING",
    isTechRole: true,
    indiaEligibilityTier: 0,
    experienceBuckets: ["FRESHER", "0_1"],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function getWhereAnd(where: unknown): Array<Record<string, unknown>> {
  const and = (where as { AND?: Array<Record<string, unknown>> })?.AND;
  return Array.isArray(and) ? and : [];
}

function hasSavedByFilter(where: unknown, expectedUserId: string): boolean {
  return getWhereAnd(where).some((cond) => {
    const savedBy = cond.savedBy as { some?: { userId?: string } } | undefined;
    return savedBy?.some?.userId === expectedUserId;
  });
}

describe("Indexed SQL Discovery — /api/jobs native DB filtering, sorting & pagination", () => {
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

  it("filters saved=true in DB before pagination/count, scoped to authenticated USER_A", async () => {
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
    expect(json.jobs[0].isSaved).toBe(true);
    expect(json.jobs[0].matchScore).toBe(91);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 24,
      total: 1,
      totalPages: 1,
      isCandidateWindowLimited: false,
    });

    const findWhere = findManyMock.mock.calls[0]?.[0]?.where;
    expect(hasSavedByFilter(findWhere, USER_A)).toBe(true);
    expect(hasSavedByFilter(findWhere, USER_B)).toBe(false);
    expect(findManyMock).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 24 }));
  });

  it("pushes category, experienceBucket, remoteScope, techOnly, and country=India directly into Prisma where with NO 150-job cap", async () => {
    const findManyMock = vi.fn().mockResolvedValue([makeDbJob("j-page-10")]);
    const countMock = vi.fn().mockResolvedValue(320);

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: findManyMock, count: countMock },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(
      new NextRequest(
        "http://localhost/api/jobs?country=India&category=BACKEND&experienceBucket=0_1&remoteScope=INDIA_REMOTE&techOnly=true&sort=best_match&page=10&limit=24"
      )
    );
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(findManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 216,
        take: 24,
        orderBy: [
          { postedAt: "desc" },
          { indiaEligibilityTier: "asc" },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      })
    );

    const andConds = getWhereAnd(findManyMock.mock.calls[0]?.[0]?.where);
    expect(andConds).toContainEqual({ indiaEligibilityTier: { lte: 2 } });
    expect(andConds).toContainEqual({ jobCategory: "BACKEND" });
    expect(andConds).toContainEqual({ experienceBuckets: { has: "0_1" } });
    expect(andConds).toContainEqual({ remoteScope: "INDIA_REMOTE" });
    expect(andConds).toContainEqual({ isTechRole: true });

    // True total beyond 150 with zero candidate-window truncation
    expect(json.pagination).toEqual({
      page: 10,
      limit: 24,
      total: 320,
      totalPages: 14,
      isCandidateWindowLimited: false,
    });
  });

  it("uses India-first SQL ordering for default market (country omitted/empty/all) best_match", async () => {
    for (const url of [
      "http://localhost/api/jobs?sort=best_match&page=2&limit=12",
      "http://localhost/api/jobs?country=&sort=best_match&page=2&limit=12",
      "http://localhost/api/jobs?country=all&sort=best_match&page=2&limit=12",
    ]) {
      const findManyMock = vi.fn().mockResolvedValue([]);
      mockWithUserDb.mockImplementation(async (_uid, fn) =>
        fn({
          job: { findMany: findManyMock, count: vi.fn().mockResolvedValue(500) },
          savedJob: { findMany: vi.fn().mockResolvedValue([]) },
          jobMatch: { findMany: vi.fn().mockResolvedValue([]) },
          profile: { findUnique: vi.fn().mockResolvedValue(null) },
        })
      );

      const res = await getJobs(new NextRequest(url));
      expect(res.status).toBe(200);
      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 12,
          take: 12,
          orderBy: [
            { indiaEligibilityTier: "asc" },
            { postedAt: "desc" },
            { createdAt: "desc" },
            { id: "asc" },
          ],
        })
      );
      const json = await res.json();
      expect(json.pagination.isCandidateWindowLimited).toBe(false);
    }
  });

  it("skips auxiliary saved/match queries when 0 jobs match", async () => {
    const savedFindManyMock = vi.fn();
    const matchFindManyMock = vi.fn();
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
        savedJob: { findMany: savedFindManyMock },
        jobMatch: { findMany: matchFindManyMock },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(new NextRequest("http://localhost/api/jobs?saved=true&page=1&limit=24"));
    expect(res.status).toBe(200);
    expect(savedFindManyMock).not.toHaveBeenCalled();
    expect(matchFindManyMock).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for invalid saved or remoteScope values", async () => {
    expect((await getJobs(new NextRequest("http://localhost/api/jobs?saved=notabool"))).status).toBe(400);
    expect((await getJobs(new NextRequest("http://localhost/api/jobs?remoteScope=ANYWHERE"))).status).toBe(400);
    expect(mockWithUserDb).not.toHaveBeenCalled();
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
