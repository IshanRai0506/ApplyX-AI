import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  classifyJobLocation,
  matchesExperienceBucket,
} from "@/lib/jobs/location-and-category";
import { inferExperienceLevel } from "@/services/discovery/types";
import { jobFilterSchema } from "@/lib/validations/job";

const USER_A = "11111111-1111-4111-8111-111111111111";

const { mockRequireApiUser, mockWithUserDb } = vi.hoisted(() => ({
  mockRequireApiUser: vi.fn(),
  mockWithUserDb: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: mockWithUserDb,
}));

import { GET as getJobs } from "@/app/api/jobs/route";

describe("Stage 7C — Remote eligibility & India city classification", () => {
  it.each([
    ["Remote, India", true, "India", null, "INDIA_REMOTE"],
    ["Remote, Worldwide", true, "Worldwide", null, "WORLDWIDE"],
    ["Remote, Global", true, "Worldwide", null, "WORLDWIDE"],
    ["Remote, US Only", true, "USA", null, "COUNTRY_RESTRICTED"],
    ["Remote, US/Canada", true, "North America", null, "COUNTRY_RESTRICTED"],
    ["Remote, EMEA", true, "EMEA", null, "COUNTRY_RESTRICTED"],
    ["Remote, Europe", true, "EMEA", null, "COUNTRY_RESTRICTED"],
    ["Remote, APAC", true, "APAC", null, "COUNTRY_RESTRICTED"],
    ["Remote, APAC (India)", true, "India", null, "INDIA_REMOTE"],
    ["Remote", true, null, null, "REMOTE_UNKNOWN"],
    ["Bangalore, India", false, "India", "Bengaluru", "ONSITE_OR_HYBRID"],
    ["Gurgaon, India", false, "India", "Gurugram", "ONSITE_OR_HYBRID"],
    ["New Delhi, India", false, "India", "Delhi NCR", "ONSITE_OR_HYBRID"],
  ] as const)(
    "classifies %s accurately",
    (rawLocation, isRemoteHint, expectedCountry, expectedCity, expectedScope) => {
      const res = classifyJobLocation(rawLocation, isRemoteHint);
      expect(res.country).toBe(expectedCountry);
      expect(res.city).toBe(expectedCity);
      expect(res.remoteScope).toBe(expectedScope);
    }
  );
});

describe("Stage 7C — Fresher & experience-level inference", () => {
  it.each([
    ["SDE-1", "", "ENTRY"],
    ["Software Engineer I", "", "ENTRY"],
    ["Associate Software Engineer", "", "ENTRY"],
    ["Graduate Engineer Trainee (GET)", "", "ENTRY"],
    ["Graduate Trainee", "", "ENTRY"],
    ["New Grad Software Engineer", "", "ENTRY"],
    ["Junior Developer", "", "ENTRY"],
    ["Entry-Level Developer", "", "ENTRY"],
    ["Fresher Backend Engineer", "", "ENTRY"],
    ["Software Engineering Intern", "", "INTERN"],
    ["Backend Internship", "", "INTERN"],
    ["Software Engineer", "Ideal for candidates with 0-1 years of experience.", "ENTRY"],
    ["Backend Engineer", "0–1 years experience required in Node.js.", "ENTRY"],
    ["Data Analyst", "0 to 1 years of experience. Freshers welcome.", "ENTRY"],
    ["QA Engineer", "1 year or less experience with testing.", "ENTRY"],
    ["Cloud Engineer", "0–2 years of experience in AWS.", "ENTRY"],
    ["Frontend Developer", "1-2 years of experience in React.", "ENTRY"],
    ["SDE-10", "", null],
    ["Software Engineer", "Build reliable distributed web services.", null],
    ["Senior Backend Engineer", "Mentor junior engineers and lead architecture.", "SENIOR"],
    ["Junior Developer", "Requires 5+ years of experience in Java.", null],
  ] as const)("infers %s -> %s", (title, description, expected) => {
    expect(inferExperienceLevel(title, description)).toBe(expected);
  });
});

describe("Stage 7C — Experience buckets & GET /api/jobs India eligibility filtering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes internships and graduate trainees in FRESHER while excluding mid/senior roles", () => {
    expect(
      matchesExperienceBucket(
        {
          experienceLevel: "INTERN",
          employmentType: "INTERNSHIP",
          title: "SWE Intern",
          description: "",
        },
        "FRESHER"
      )
    ).toBe(true);

    expect(
      matchesExperienceBucket(
        {
          experienceLevel: "ENTRY",
          employmentType: "GRADUATE",
          title: "Graduate Engineer Trainee",
          description: "",
        },
        "FRESHER"
      )
    ).toBe(true);

    expect(
      matchesExperienceBucket(
        {
          experienceLevel: "SENIOR",
          employmentType: "FULL_TIME",
          title: "Senior Engineer",
          description: "Mentor entry level engineers",
        },
        "FRESHER"
      )
    ).toBe(false);
  });

  it("preserves backward-compatible jobFilterSchema with new REMOTE_UNKNOWN scope", () => {
    expect(
      jobFilterSchema.safeParse({
        country: "India",
        experienceBucket: "FRESHER",
        remoteScope: "REMOTE_UNKNOWN",
        sort: "best_match",
      }).success
    ).toBe(true);
  });

  it("filters out US-only, EMEA, and ambiguous Remote jobs when country=India while preserving India and Worldwide jobs", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const now = new Date();
    const mockJobs = [
      {
        id: "job-india-onsite",
        title: "SDE-1",
        company: "Bengaluru Tech",
        country: "India",
        city: "Bengaluru",
        location: "Bengaluru, India",
        workMode: "ONSITE",
        employmentType: "FULL_TIME",
        experienceLevel: "ENTRY",
        description: "0-1 years experience",
        postedAt: now,
        createdAt: now,
        updatedAt: now,
        lastVerifiedAt: now,
      },
      {
        id: "job-worldwide",
        title: "Graduate Engineer",
        company: "Global Remote Co",
        country: "Worldwide",
        city: null,
        location: "Remote, Worldwide",
        workMode: "REMOTE",
        employmentType: "GRADUATE",
        experienceLevel: "ENTRY",
        description: "Remote worldwide",
        postedAt: now,
        createdAt: now,
        updatedAt: now,
        lastVerifiedAt: now,
      },
      {
        id: "job-us-only",
        title: "Junior Engineer",
        company: "US Co",
        country: "USA",
        city: null,
        location: "Remote, US Only",
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        experienceLevel: "ENTRY",
        description: "US only",
        postedAt: now,
        createdAt: now,
        updatedAt: now,
        lastVerifiedAt: now,
      },
      {
        id: "job-ambiguous",
        title: "Backend Engineer",
        company: "Mystery Co",
        country: null,
        city: null,
        location: "Remote",
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        experienceLevel: null,
        description: "Remote",
        postedAt: now,
        createdAt: now,
        updatedAt: now,
        lastVerifiedAt: now,
      },
    ];

    const findManyMock = vi.fn().mockResolvedValue(mockJobs.slice(0, 2));
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        job: {
          findMany: findManyMock,
          count: vi.fn().mockResolvedValue(2),
        },
        savedJob: { findMany: vi.fn().mockResolvedValue([]) },
        jobMatch: {
          findMany: vi.fn().mockResolvedValue([
            { jobId: "job-india-onsite", overallScore: 70 },
            { jobId: "job-worldwide", overallScore: 85 },
          ]),
        },
        profile: { findUnique: vi.fn().mockResolvedValue(null) },
      })
    );

    const res = await getJobs(
      new NextRequest("http://localhost/api/jobs?country=India&sort=best_match")
    );
    expect(res.status).toBe(200);
    const andConds =
      (findManyMock.mock.calls[0]?.[0]?.where as { AND?: Array<Record<string, unknown>> })?.AND ??
      [];
    expect(andConds).toContainEqual({ indiaEligibilityTier: { lte: 2 } });
    const json = await res.json();
    expect(json.jobs.map((j: { id: string }) => j.id)).toEqual([
      "job-india-onsite",
      "job-worldwide",
    ]);
  });
});
