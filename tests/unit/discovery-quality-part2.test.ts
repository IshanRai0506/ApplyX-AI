import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ashbyAdapter,
  greenhouseAdapter,
  leverAdapter,
  prioritizeAndCapJobs,
  workableAdapter,
} from "@/services/discovery/adapters/ats-public";
import { inferExperienceLevel, type NormalizedJob } from "@/services/discovery/types";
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

const ENV_KEYS = [
  "GREENHOUSE_BOARDS",
  "LEVER_BOARDS",
  "ASHBY_BOARDS",
  "WORKABLE_BOARDS",
  "SMARTRECRUITERS_BOARDS",
] as const;

let savedEnv: Record<string, string | undefined> = {};

function makeNormalizedJob(overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    title: "Software Engineer",
    company: "Acme Corp",
    location: "San Francisco, CA",
    country: "United States",
    city: "San Francisco",
    workMode: "ONSITE",
    employmentType: "FULL_TIME",
    experienceLevel: "MID",
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    requiredSkills: [],
    preferredSkills: [],
    skills: [],
    description: "Build scalable distributed systems and backend services for our platform.",
    postedAt: new Date("2026-12-01T00:00:00.000Z"),
    expiresAt: null,
    applicationUrl: "https://example.com/jobs/1",
    atsPlatform: "GREENHOUSE",
    source: "GREENHOUSE",
    sourceId: "acme:1",
    ...overrides,
  };
}

function mockJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  lockStore.reset();
  prismaMock.$queryRaw.mockImplementation(lockSql.$queryRaw);
  prismaMock.$executeRaw.mockImplementation(lockSql.$executeRaw);
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
    fn(prismaMock)
  );
  prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

describe("Stage 7D-E Part 2 — Improvement A: Smart Board Prioritization", () => {
  it("orders jobs deterministically when exceeding cap: India+fresher > other India > Worldwide > other/unknown remote", () => {
    const jobs: NormalizedJob[] = [
      makeNormalizedJob({ sourceId: "other-us", country: "United States", workMode: "ONSITE", experienceLevel: "MID" }),
      makeNormalizedJob({ sourceId: "remote-unknown", country: null, location: "Remote", workMode: "REMOTE", experienceLevel: "ENTRY" }),
      makeNormalizedJob({ sourceId: "worldwide", country: "Worldwide", location: "Remote - Worldwide", workMode: "REMOTE", experienceLevel: "MID" }),
      makeNormalizedJob({ sourceId: "india-senior", country: "India", location: "Bengaluru, India", workMode: "ONSITE", experienceLevel: "SENIOR" }),
      makeNormalizedJob({ sourceId: "india-fresher", country: "India", location: "Hyderabad, India", workMode: "ONSITE", experienceLevel: "ENTRY" }),
      makeNormalizedJob({ sourceId: "india-remote-intern", country: "India", location: "Remote, India", workMode: "REMOTE", experienceLevel: "INTERN", employmentType: "INTERNSHIP" }),
      makeNormalizedJob({ sourceId: "dropped-us", country: "United States", location: "Austin, TX", workMode: "ONSITE", experienceLevel: "SENIOR" }),
    ];

    const result = prioritizeAndCapJobs(jobs, 6);
    expect(result.map((j) => j.sourceId)).toEqual([
      "india-fresher",
      "india-remote-intern",
      "india-senior",
      "worldwide",
      "other-us",
      "remote-unknown",
    ]);
  });

  it("retains India/fresher jobs past index 20 within the 20-job cap on Greenhouse, Lever, Ashby, and Workable", async () => {
    process.env.GREENHOUSE_BOARDS = "testgh";
    process.env.LEVER_BOARDS = "testlv";
    process.env.ASHBY_BOARDS = "testash";
    process.env.WORKABLE_BOARDS = "testwk";

    const ghJobs = [
      ...Array.from({ length: 24 }, (_, i) => ({
        id: i + 1,
        title: `US Backend Engineer ${i + 1}`,
        location: { name: "New York, NY" },
        absolute_url: `https://boards.greenhouse.io/testgh/jobs/${i + 1}`,
        content: "<p>US role requiring 4+ years experience</p>",
      })),
      {
        id: 999,
        title: "Graduate Engineer Trainee",
        location: { name: "Bengaluru, India" },
        absolute_url: "https://boards.greenhouse.io/testgh/jobs/999",
        content: "<p>0-1 years experience in Bengaluru</p>",
      },
    ];

    const lvJobs = [
      ...Array.from({ length: 24 }, (_, i) => ({
        id: `lv-${i + 1}`,
        text: `US Product Engineer ${i + 1}`,
        categories: { location: "San Francisco, CA" },
        hostedUrl: `https://jobs.lever.co/testlv/lv-${i + 1}`,
        descriptionPlain: "3+ years experience",
      })),
      {
        id: "lv-india",
        text: "Software Engineer Intern",
        categories: { location: "Pune, India" },
        hostedUrl: "https://jobs.lever.co/testlv/lv-india",
        descriptionPlain: "Internship in Pune",
      },
    ];

    const ashJobs = [
      ...Array.from({ length: 24 }, (_, i) => ({
        id: `ash-${i + 1}`,
        title: `US Platform Engineer ${i + 1}`,
        location: "Austin, TX",
        jobUrl: `https://jobs.ashbyhq.com/testash/ash-${i + 1}`,
        descriptionPlain: "Requires 5+ years",
      })),
      {
        id: "ash-india",
        title: "Associate Software Engineer",
        location: "Mumbai, India",
        jobUrl: "https://jobs.ashbyhq.com/testash/ash-india",
        descriptionPlain: "0-2 years experience",
      },
    ];

    const wkJobs = [
      ...Array.from({ length: 24 }, (_, i) => ({
        shortcode: `WK${i + 1}`,
        title: `UK Engineer ${i + 1}`,
        country: "United Kingdom",
        city: "London",
        url: `https://apply.workable.com/testwk/j/WK${i + 1}/`,
        description: "<p>London role</p>",
      })),
      {
        shortcode: "WKINDIA",
        title: "Junior Software Engineer",
        country: "India",
        city: "Hyderabad",
        url: "https://apply.workable.com/testwk/j/WKINDIA/",
        description: "<p>0-1 years experience in Hyderabad</p>",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("greenhouse.io")) return mockJsonResponse({ jobs: ghJobs });
      if (url.includes("lever.co")) return mockJsonResponse(lvJobs);
      if (url.includes("ashbyhq.com")) return mockJsonResponse({ jobs: ashJobs });
      if (url.includes("workable.com")) return mockJsonResponse({ jobs: wkJobs });
      throw new Error(`Unexpected URL: ${url}`);
    });

    const [gh, lv, ash, wk] = await Promise.all([
      greenhouseAdapter.fetchJobsWithMeta!(),
      leverAdapter.fetchJobsWithMeta!(),
      ashbyAdapter.fetchJobsWithMeta!(),
      workableAdapter.fetchJobsWithMeta!(),
    ]);

    expect(gh.jobs).toHaveLength(20);
    expect(gh.jobs[0]?.sourceId).toBe("testgh:999");

    expect(lv.jobs).toHaveLength(20);
    expect(lv.jobs[0]?.sourceId).toBe("testlv:lv-india");

    expect(ash.jobs).toHaveLength(20);
    expect(ash.jobs[0]?.sourceId).toBe("testash:ash-india");

    expect(wk.jobs).toHaveLength(20);
    expect(wk.jobs[0]?.sourceId).toBe("testwk:WKINDIA");
  });
});

describe("Stage 7D-E Part 2 — Improvement B: Workable ?details=true Enrichment", () => {
  it("requests ?details=true, strips HTML, and leaves missing descriptions empty without synthesizing title", async () => {
    process.env.WORKABLE_BOARDS = "apna";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse({
        jobs: [
          {
            shortcode: "ABC1",
            title: "Backend Engineer",
            country: "India",
            city: "Bengaluru",
            url: "https://apply.workable.com/apna/j/ABC1/",
            description: "<h3>Requirements</h3><p>0-1 years with <strong>Node.js</strong> &amp; TypeScript.</p>",
          },
          {
            shortcode: "ABC2",
            title: "Frontend Engineer",
            country: "India",
            city: "Mumbai",
            url: "https://apply.workable.com/apna/j/ABC2/",
          },
          {
            shortcode: "BADURL",
            title: "Malicious Job",
            country: "India",
            url: "javascript:alert(1)",
            description: "<p>Should be rejected</p>",
          },
        ],
      })
    );

    const res = await workableAdapter.fetchJobsWithMeta!();
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://apply.workable.com/api/v1/widget/accounts/apna?details=true",
      expect.any(Object)
    );
    expect(res.status).toBe("OK");
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs[0]?.description).toContain("Requirements");
    expect(res.jobs[0]?.description).toContain("0-1 years with Node.js & TypeScript.");
    expect(res.jobs[0]?.description).not.toContain("<h3>");
    expect(res.jobs[1]?.description).toBe("");
    expect(res.jobs[1]?.description).not.toBe("Frontend Engineer");
  });

  it("handles failed Workable requests and malformed payloads gracefully", async () => {
    process.env.WORKABLE_BOARDS = "apna";

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
    const errRes = await workableAdapter.fetchJobsWithMeta!();
    expect(errRes.status).toBe("ERROR");
    expect(errRes.jobs).toEqual([]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(mockJsonResponse({ jobs: [null, { shortcode: 123 }] }));
    const malformedRes = await workableAdapter.fetchJobsWithMeta!();
    expect(malformedRes.status).toBe("OK");
    expect(malformedRes.jobs).toEqual([]);
  });
});

describe("Stage 7D-E Part 2 — Improvement C: Longer-Description Experience Inference", () => {
  it("detects 0-1 years and 0-2 years past char 1200 in Requirements/Qualifications sections", () => {
    const longIntro = "About our company: ".padEnd(1400, "We build cloud products. ");
    const entryDesc = `${longIntro}\n\nQualifications\n- 0-1 years of software engineering experience\n- Strong CS fundamentals`;
    expect(inferExperienceLevel("Software Engineer", entryDesc)).toBe("ENTRY");

    const fresherDesc = `${longIntro}\n\nRequirements:\n- Freshers welcome (0-2 years)\n- Knowledge of React`;
    expect(inferExperienceLevel("Software Developer", fresherDesc)).toBe("ENTRY");
  });

  it("detects late 5+ years senior requirements without misclassifying as ENTRY", () => {
    const longIntro = "Company overview ".padEnd(1500, "Leading fintech innovator. ");
    const seniorDesc = `${longIntro}\n\nMinimum Qualifications\n- 5+ years of backend architecture experience`;
    expect(inferExperienceLevel("Software Engineer", seniorDesc)).toBe("SENIOR");
  });

  it("ignores unrelated numbers like 2024, 500+ clients, and 10,000+ users, returning null when unknown", () => {
    const longIntro = "Founded in 2024, serving 500+ clients and 10,000+ users globally. ".padEnd(1400, "Great culture. ");
    const neutralDesc = `${longIntro}\n\nWhat you will do\n- Collaborate with product teams`;
    expect(inferExperienceLevel("Software Engineer", neutralDesc)).toBeNull();
  });

  it("preserves explicit title precedence", () => {
    expect(inferExperienceLevel("Senior Software Engineer", "Qualifications: 0-1 years")).toBe("SENIOR");
    expect(inferExperienceLevel("Graduate Engineer Trainee", "Requirements: Bachelor's degree in CS")).toBe("ENTRY");
    expect(inferExperienceLevel("Software Engineer Intern", "Requirements: 3+ years")).toBe("INTERN");
  });
});

describe("Stage 7D-E Part 2 — Improvement D: Cross-Source Description Enrichment", () => {
  it("upgrades empty, title-only, and incomplete stored descriptions while preserving rich ones and existing IDs", async () => {
    const emptyDescJob = makeNormalizedJob({
      title: "Backend Engineer",
      company: "AlphaTech",
      location: "Bengaluru, India",
      country: "India",
      city: "Bengaluru",
      workMode: "ONSITE",
      applicationUrl: "https://jobs.example.com/alphatech/1",
      source: "GREENHOUSE",
      sourceId: "alphatech:1",
      description:
        "We are hiring a Backend Engineer in Bengaluru with 0-1 years of experience in Node.js, PostgreSQL, and distributed APIs.",
    });

    const titleOnlyJob = makeNormalizedJob({
      title: "Product Analyst",
      company: "BetaCorp",
      location: "Mumbai, India",
      country: "India",
      city: "Mumbai",
      workMode: "ONSITE",
      applicationUrl: "https://jobs.example.com/betacorp/2",
      source: "WORKABLE",
      sourceId: "betacorp:2",
      description:
        "Join BetaCorp in Mumbai to analyze product funnels, SQL metrics, and user retention cohorts across mobile and web.",
    });

    const richPreservedJob = makeNormalizedJob({
      title: "Platform Engineer",
      company: "GammaLabs",
      location: "Pune, India",
      country: "India",
      city: "Pune",
      workMode: "ONSITE",
      applicationUrl: "https://jobs.example.com/gammalabs/3",
      source: "LEVER",
      sourceId: "gammalabs:3",
      description: "Short cross-source summary for Platform Engineer role in Pune.",
    });

    const equalQualityJob = makeNormalizedJob({
      title: "Data Engineer",
      company: "DeltaAI",
      location: "Hyderabad, India",
      country: "India",
      city: "Hyderabad",
      workMode: "ONSITE",
      applicationUrl: "https://jobs.example.com/deltaai/4",
      source: "ASHBY",
      sourceId: "deltaai:4",
      description:
        "Build reliable ETL pipelines and data warehouses in Hyderabad using Python, Spark, and modern cloud orchestration tools.",
    });

    prismaMock.discoveryRun.findFirst.mockResolvedValueOnce(null);
    prismaMock.discoveryRun.create.mockResolvedValueOnce({ id: "run-1" });
    prismaMock.discoveryRun.update.mockResolvedValueOnce({ id: "run-1" });

    // 1. Existing DB metadata rows (no description selected in initial query)
    prismaMock.job.findMany
      .mockResolvedValueOnce([
        {
          id: "existing-empty-id",
          title: "Backend Engineer",
          company: "AlphaTech",
          location: "Bengaluru, India",
          applicationUrl: "https://jobs.example.com/alphatech/1",
          source: "WORKABLE",
          sourceId: "alphatech:wk1",
        },
        {
          id: "existing-title-only-id",
          title: "Product Analyst",
          company: "BetaCorp",
          location: "Mumbai, India",
          applicationUrl: "https://jobs.example.com/betacorp/2",
          source: "GREENHOUSE",
          sourceId: "betacorp:gh2",
        },
        {
          id: "existing-rich-id",
          title: "Platform Engineer",
          company: "GammaLabs",
          location: "Pune, India",
          applicationUrl: "https://jobs.example.com/gammalabs/3",
          source: "GREENHOUSE",
          sourceId: "gammalabs:gh3",
        },
        {
          id: "existing-equal-id",
          title: "Data Engineer",
          company: "DeltaAI",
          location: "Hyderabad, India",
          applicationUrl: "https://jobs.example.com/deltaai/4",
          source: "LEVER",
          sourceId: "deltaai:lv4",
        },
      ])
      // 2. Selective description query for qualifying cross-source matches
      .mockResolvedValueOnce([
        {
          id: "existing-empty-id",
          description: "",
        },
        {
          id: "existing-title-only-id",
          description: "product analyst",
        },
        {
          id: "existing-rich-id",
          description:
            "Detailed existing description for Platform Engineer in Pune covering Kubernetes, Terraform, observability, and multi-region reliability.",
        },
        {
          id: "existing-equal-id",
          description:
            "Existing comprehensive Data Engineer description in Hyderabad covering Python, Airflow, Snowflake, and streaming ingestion pipelines.",
        },
      ]);

    prismaMock.job.update.mockResolvedValue({});
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.profile.findMany.mockResolvedValue([]);

    const fakeAdapter = {
      name: "TEST_SOURCE",
      fetchJobs: async () => [emptyDescJob, titleOnlyJob, richPreservedJob, equalQualityJob],
    };

    const result = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [fakeAdapter],
    });

    expect(result.newJobs).toBe(0);
    expect(result.jobsFound).toBe(4);
    expect(prismaMock.job.upsert).not.toHaveBeenCalled();

    const updateCalls = prismaMock.job.update.mock.calls.map((c) => c[0]);
    const byId = new Map(updateCalls.map((c) => [c.where.id, c.data]));

    // Empty description upgraded + experienceLevel updated from 0-1 years
    expect(byId.get("existing-empty-id")?.description).toBe(emptyDescJob.description);
    expect(byId.get("existing-empty-id")?.experienceLevel).toBe("ENTRY");

    // Title-only description upgraded
    expect(byId.get("existing-title-only-id")?.description).toBe(titleOnlyJob.description);

    // Rich & equal-quality descriptions NOT overwritten (batched via single refresh updateMany instead of per-job update)
    expect(byId.has("existing-rich-id")).toBe(false);
    expect(byId.has("existing-equal-id")).toBe(false);
    const refreshBatchCall = prismaMock.job.updateMany.mock.calls.find(
      (c) => Array.isArray(c[0]?.where?.id?.in)
    );
    expect(refreshBatchCall?.[0]?.where?.id?.in).toEqual([
      "existing-rich-id",
      "existing-equal-id",
    ]);
    expect(refreshBatchCall?.[0]?.data).not.toHaveProperty("description");
  });

  it("preserves existing description on same-source upsert when incoming is empty/whitespace and updates when incoming is valid", async () => {
    const emptyIncomingJob = makeNormalizedJob({
      title: "Backend Engineer",
      company: "KeepCo",
      source: "WORKABLE",
      sourceId: "keepco:1",
      description: "   ",
      applicationUrl: "https://apply.workable.com/keepco/j/1/",
    });
    const fillEmptyJob = makeNormalizedJob({
      title: "Frontend Engineer",
      company: "FillCo",
      source: "WORKABLE",
      sourceId: "fillco:2",
      description: "Build accessible React and TypeScript interfaces for our SaaS web app.",
      applicationUrl: "https://apply.workable.com/fillco/j/2/",
    });
    const updateValidJob = makeNormalizedJob({
      title: "Data Engineer",
      company: "UpdateCo",
      source: "WORKABLE",
      sourceId: "updateco:3",
      description: "Updated comprehensive data engineering responsibilities using dbt and Snowflake.",
      applicationUrl: "https://apply.workable.com/updateco/j/3/",
    });

    prismaMock.discoveryRun.findFirst.mockResolvedValueOnce(null);
    prismaMock.discoveryRun.create.mockResolvedValueOnce({ id: "run-2" });
    prismaMock.discoveryRun.update.mockResolvedValueOnce({ id: "run-2" });
    prismaMock.job.findMany.mockResolvedValueOnce([
      {
        id: "same-1",
        title: "Backend Engineer",
        company: "KeepCo",
        location: "San Francisco, CA",
        applicationUrl: "https://apply.workable.com/keepco/j/1/",
        source: "WORKABLE",
        sourceId: "keepco:1",
        description: "Rich existing description that must not be erased by an empty payload.",
      },
      {
        id: "same-2",
        title: "Frontend Engineer",
        company: "FillCo",
        location: "San Francisco, CA",
        applicationUrl: "https://apply.workable.com/fillco/j/2/",
        source: "WORKABLE",
        sourceId: "fillco:2",
        description: "",
      },
      {
        id: "same-3",
        title: "Data Engineer",
        company: "UpdateCo",
        location: "San Francisco, CA",
        applicationUrl: "https://apply.workable.com/updateco/j/3/",
        source: "WORKABLE",
        sourceId: "updateco:3",
        description: "Previous valid data engineering job description.",
      },
    ]);
    prismaMock.job.upsert.mockImplementation(async (args) => ({ id: args.where.source_sourceId.sourceId }));
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.profile.findMany.mockResolvedValue([]);

    await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      adapters: [
        {
          name: "WORKABLE",
          fetchJobs: async () => [emptyIncomingJob, fillEmptyJob, updateValidJob],
        },
      ],
    });

    expect(prismaMock.job.upsert).toHaveBeenCalledTimes(3);
    const bySourceId = new Map(
      prismaMock.job.upsert.mock.calls.map((c) => [c[0].where.source_sourceId.sourceId, c[0]])
    );

    // 1. Existing rich description + incoming whitespace -> omitted from update
    expect(bySourceId.get("keepco:1")?.update).not.toHaveProperty("description");
    expect(bySourceId.get("keepco:1")?.create.description).toBe("   ");

    // 2. Existing empty description + incoming valid -> stored
    expect(bySourceId.get("fillco:2")?.update.description).toBe(fillEmptyJob.description);

    // 3. Existing valid description + incoming valid -> updated normally
    expect(bySourceId.get("updateco:3")?.update.description).toBe(updateValidJob.description);
  });
});
