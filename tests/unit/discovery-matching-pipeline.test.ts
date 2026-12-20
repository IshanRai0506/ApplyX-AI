import { beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";

type MatchRow = {
  userId: string;
  jobId: string;
  overallScore: number;
  technicalSkillScore: number;
  educationScore: number;
  experienceScore: number;
  projectScore: number;
  keywordScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  relevantProjects: string[];
  relevantExperiences: string[];
  gaps: string[];
  learningAreas: string[];
  explanation: string;
  weightsUsed: Record<string, number>;
};

const { prismaMock, withUserDbMock, jobMatchStore } = vi.hoisted(() => {
  const store = new Map<string, MatchRow>();

  const txMock = {
    jobMatch: {
      upsert: vi.fn(
        async (args: {
          where: { userId_jobId: { userId: string; jobId: string } };
          update: Partial<MatchRow>;
          create: MatchRow;
        }) => {
          const { userId, jobId } = args.where.userId_jobId;
          const key = `${userId}:${jobId}`;
          const existing = store.get(key);
          if (existing) {
            const updated: MatchRow = { ...existing, ...args.update };
            store.set(key, updated);
            return updated;
          }
          const created: MatchRow = { ...args.create };
          store.set(key, created);
          return created;
        }
      ),
    },
    notification: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: "notif-1" })),
    },
  };

  return {
    jobMatchStore: store,
    prismaMock: {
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
      },
      profile: {
        findMany: vi.fn(),
      },
    },
    withUserDbMock: vi.fn(
      async (userId: string, fn: (tx: typeof txMock) => Promise<unknown>) => {
        void userId;
        return fn(txMock);
      }
    ),
    txMock,
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: prismaMock,
  withUserDb: withUserDbMock,
}));

import { runWorldwideDiscovery } from "@/services/discovery/engine";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const JOB_EXISTING = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const JOB_NEW = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const JOB_EXCLUDED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const JOB_EMPTY_AI = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function makeProfile(
  userId: string,
  overrides: {
    skills?: Array<{ name: string; category: string }>;
    excludedCompanies?: string[];
  } = {}
) {
  return {
    userId,
    email: `${userId}@example.com`,
    summary: "Full-stack engineer working with TypeScript, React, and PostgreSQL.",
    skills: overrides.skills ?? [
      { name: "TypeScript", category: "TECHNICAL" },
      { name: "React", category: "TECHNICAL" },
      { name: "PostgreSQL", category: "TECHNICAL" },
    ],
    educations: [
      {
        institution: "State University",
        degree: "B.Tech",
        fieldOfStudy: "Computer Science",
      },
    ],
    experiences: [
      {
        company: "Acme Labs",
        title: "Software Engineer",
        description: "Built TypeScript and React systems with PostgreSQL.",
        highlights: ["Reduced API latency"],
      },
    ],
    projects: [
      {
        name: "ApplyX",
        description: "Job discovery platform",
        technologies: ["TypeScript", "Next.js"],
        highlights: ["Built REST APIs"],
      },
    ],
    preferences: {
      discoveryEnabled: true,
      excludedCompanies: overrides.excludedCompanies ?? [],
    },
  };
}

function makeDbJob(
  id: string,
  overrides: {
    title?: string;
    company?: string;
    skills?: string[];
    requiredSkills?: string[];
    experienceLevel?: string;
  } = {}
) {
  return {
    id,
    title: overrides.title ?? "Software Engineer",
    company: overrides.company ?? "GoodCorp",
    country: "India",
    workMode: "REMOTE",
    employmentType: "FULL_TIME",
    salaryMax: 1500000,
    description: "Build scalable web services using TypeScript, React, and PostgreSQL.",
    skills: overrides.skills ?? ["TypeScript", "React", "PostgreSQL"],
    requiredSkills: overrides.requiredSkills ?? [],
    experienceLevel: overrides.experienceLevel ?? "ENTRY",
  };
}

describe("Stage 7F-D1 — Matching Correctness, AI Preservation & Error Reporting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jobMatchStore.clear();
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-7fd1" });
    prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-7fd1" });
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.update.mockResolvedValue({});
  });

  it("preserves existing AI explanation, gaps, and learningAreas on update while updating deterministic scores and creating defaults for new rows", async () => {
    const aiExplanation = "AI insight: strong TypeScript and React alignment for this backend role.";
    const aiGaps = ["AI gap: hands-on Kubernetes production experience"];
    const aiLearningAreas = ["AI learning: deploy a clustered service with Helm"];

    // Seed an existing AI-enriched JobMatch with outdated deterministic scores
    jobMatchStore.set(`${USER_A}:${JOB_EXISTING}`, {
      userId: USER_A,
      jobId: JOB_EXISTING,
      overallScore: 12,
      technicalSkillScore: 10,
      educationScore: 10,
      experienceScore: 10,
      projectScore: 10,
      keywordScore: 10,
      matchedSkills: [],
      missingSkills: ["TypeScript", "React", "PostgreSQL"],
      relevantProjects: [],
      relevantExperiences: [],
      gaps: aiGaps,
      learningAreas: aiLearningAreas,
      explanation: aiExplanation,
      weightsUsed: { technicalSkills: 0.1 },
    });

    // Seed an existing row with intentionally empty AI fields to verify no invented fallback overwrite
    jobMatchStore.set(`${USER_A}:${JOB_EMPTY_AI}`, {
      userId: USER_A,
      jobId: JOB_EMPTY_AI,
      overallScore: 5,
      technicalSkillScore: 5,
      educationScore: 5,
      experienceScore: 5,
      projectScore: 5,
      keywordScore: 5,
      matchedSkills: [],
      missingSkills: ["TypeScript"],
      relevantProjects: [],
      relevantExperiences: [],
      gaps: [],
      learningAreas: [],
      explanation: "",
      weightsUsed: { technicalSkills: 0.1 },
    });

    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([
        makeDbJob(JOB_EXISTING),
        makeDbJob(JOB_EMPTY_AI, { skills: ["TypeScript", "Go"] }),
        makeDbJob(JOB_NEW, { skills: ["TypeScript", "Docker"] }),
        makeDbJob(JOB_EXCLUDED, { company: "BlockedInc" }),
      ]); // recentPublicJobs

    prismaMock.profile.findMany.mockResolvedValueOnce([
      makeProfile(USER_A, { excludedCompanies: ["blockedinc"] }),
    ]);

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "TEST_SOURCE",
          fetchJobs: async () => [],
        },
      ],
    });

    // Verify per-user transaction isolation
    expect(withUserDbMock).toHaveBeenCalledTimes(1);
    expect(withUserDbMock).toHaveBeenCalledWith(USER_A, expect.any(Function));

    // Legacy matchesCreated counts all processed upserts (2 updates + 1 insert), skipping excluded company
    expect(summary.status).toBe("COMPLETED");
    expect(summary.matchesCreated).toBe(3);
    expect(jobMatchStore.has(`${USER_A}:${JOB_EXCLUDED}`)).toBe(false);

    // 1. Existing AI-enriched match preserves AI text/arrays while updating deterministic scores
    const updatedAi = jobMatchStore.get(`${USER_A}:${JOB_EXISTING}`)!;
    expect(updatedAi.explanation).toBe(aiExplanation);
    expect(updatedAi.gaps).toEqual(aiGaps);
    expect(updatedAi.learningAreas).toEqual(aiLearningAreas);
    expect(updatedAi.overallScore).toBeGreaterThan(80);
    expect(updatedAi.technicalSkillScore).toBe(100);
    expect(updatedAi.matchedSkills).toEqual(["TypeScript", "React", "PostgreSQL"]);
    expect(updatedAi.missingSkills).toEqual([]);
    expect(updatedAi.weightsUsed).toMatchObject({ technicalSkills: 0.4 });

    // 2. Existing empty AI fields are preserved as-is without inventing replacements
    const updatedEmpty = jobMatchStore.get(`${USER_A}:${JOB_EMPTY_AI}`)!;
    expect(updatedEmpty.explanation).toBe("");
    expect(updatedEmpty.gaps).toEqual([]);
    expect(updatedEmpty.learningAreas).toEqual([]);
    expect(updatedEmpty.technicalSkillScore).toBe(50);

    // 3. New JobMatch receives deterministic defaults
    const createdNew = jobMatchStore.get(`${USER_A}:${JOB_NEW}`)!;
    expect(createdNew.userId).toBe(USER_A);
    expect(createdNew.jobId).toBe(JOB_NEW);
    expect(createdNew.matchedSkills).toEqual(["TypeScript"]);
    expect(createdNew.missingSkills).toEqual(["Docker"]);
    expect(createdNew.gaps.length).toBeGreaterThan(0);
    expect(createdNew.learningAreas.length).toBeGreaterThan(0);
    expect(createdNew.explanation).toContain("Calculated transparently");
    expect(createdNew.explanation).toContain("not an employer ATS score");
  });

  it("isolates per-user matching failures, emits safe MATCH_USER error/warning without leaking secrets or PII, and continues processing subsequent users as PARTIAL", async () => {
    const warnSpy = vi.spyOn(logger, "warn");

    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([makeDbJob(JOB_NEW)]); // recentPublicJobs

    prismaMock.profile.findMany.mockResolvedValueOnce([
      makeProfile(USER_A),
      makeProfile(USER_B),
    ]);

    const sensitiveErr = new Error(
      `postgresql://user:supersecret@db/applyx SELECT * FROM profiles WHERE email='${USER_A}@example.com'`
    );
    sensitiveErr.name = "CUSTOM_LEAKED_TOKEN_ERROR";

    withUserDbMock
      .mockRejectedValueOnce(sensitiveErr)
      .mockImplementationOnce(async (_userId, fn) => {
        const txMock = {
          jobMatch: {
            upsert: vi.fn(
              async (args: { create: MatchRow; where: { userId_jobId: { userId: string; jobId: string } } }) => {
                const { userId, jobId } = args.where.userId_jobId;
                jobMatchStore.set(`${userId}:${jobId}`, { ...args.create });
                return args.create;
              }
            ),
          },
          notification: {
            findFirst: vi.fn(async () => null),
            create: vi.fn(async () => ({ id: "notif-b" })),
          },
        };
        return fn(txMock as never);
      });

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "TEST_SOURCE",
          fetchJobs: async () => [],
        },
      ],
    });

    // User A failed, User B still succeeded
    expect(withUserDbMock).toHaveBeenCalledTimes(2);
    expect(jobMatchStore.has(`${USER_A}:${JOB_NEW}`)).toBe(false);
    expect(jobMatchStore.has(`${USER_B}:${JOB_NEW}`)).toBe(true);
    expect(summary.matchesCreated).toBe(1);
    expect(summary.status).toBe("PARTIAL");

    // DiscoveryRun.errors records sanitized MATCH_USER error
    const runUpdateData = prismaMock.discoveryRun.update.mock.calls[0]?.[0]?.data;
    expect(runUpdateData.status).toBe("PARTIAL");
    expect(runUpdateData.errors).toEqual([
      {
        source: "MATCH_USER",
        message: "Matching failed for a user (Error)",
      },
    ]);

    // Safe structured warning emitted
    expect(warnSpy).toHaveBeenCalledWith("Per-user job matching failed", {
      source: "MATCH_USER",
      errorType: "Error",
      reason: "User matching transaction failed",
    });

    // Ensure neither raw message, custom Error.name, nor user PII leaked into logs or DiscoveryRun.errors
    const serializedErrors = JSON.stringify(runUpdateData.errors);
    const matchWarn = warnSpy.mock.calls.find(
      (c) => c[0] === "Per-user job matching failed"
    );
    const serializedWarn = JSON.stringify(matchWarn);

    for (const forbidden of [
      "supersecret",
      "postgresql://",
      "SELECT * FROM profiles",
      "CUSTOM_LEAKED_TOKEN_ERROR",
      USER_A,
      `${USER_A}@example.com`,
    ]) {
      expect(serializedErrors).not.toContain(forbidden);
      expect(serializedWarn).not.toContain(forbidden);
    }
  });

  it("retains allowlisted standard Error.name and uses primitive typeof label for non-Error throws", async () => {
    const warnSpy = vi.spyOn(logger, "warn");

    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([makeDbJob(JOB_NEW)]); // recentPublicJobs

    prismaMock.profile.findMany.mockResolvedValueOnce([
      makeProfile(USER_A),
      makeProfile(USER_B),
    ]);

    withUserDbMock
      .mockRejectedValueOnce(new TypeError("sensitive internal detail"))
      .mockRejectedValueOnce("raw sensitive string thrown");

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "TEST_SOURCE",
          fetchJobs: async () => [],
        },
      ],
    });

    expect(summary.status).toBe("PARTIAL");
    expect(summary.matchesCreated).toBe(0);

    const runErrors = prismaMock.discoveryRun.update.mock.calls[0]?.[0]?.data?.errors;
    expect(runErrors).toEqual([
      {
        source: "MATCH_USER",
        message: "Matching failed for a user (TypeError)",
      },
      {
        source: "MATCH_USER",
        message: "Matching failed for a user (string)",
      },
    ]);

    expect(warnSpy).toHaveBeenCalledWith("Per-user job matching failed", {
      source: "MATCH_USER",
      errorType: "TypeError",
      reason: "User matching transaction failed",
    });
    expect(warnSpy).toHaveBeenCalledWith("Per-user job matching failed", {
      source: "MATCH_USER",
      errorType: "string",
      reason: "User matching transaction failed",
    });

    const serializedAll = JSON.stringify({ runErrors, calls: warnSpy.mock.calls });
    expect(serializedAll).not.toContain("sensitive internal detail");
    expect(serializedAll).not.toContain("raw sensitive string thrown");
  });
});
