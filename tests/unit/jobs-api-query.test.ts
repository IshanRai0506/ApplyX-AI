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
