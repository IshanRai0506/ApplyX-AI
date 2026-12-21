import { beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import { createMockLockSqlHandlers, createMockLockStore } from "../helpers/mock-discovery-lock";

const lockStore = createMockLockStore();
const lockSql = createMockLockSqlHandlers(lockStore);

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

const { prismaMock, withUserDbMock, jobMatchStore, txMock } = vi.hoisted(() => {
  const store = new Map<string, MatchRow>();

  const tx = {
    jobMatch: {
      findMany: vi.fn(
        async (args: {
          where: { userId: string; jobId: { in: string[] } };
          select?: Record<string, boolean>;
        }) => {
          const idSet = new Set(args.where.jobId.in);
          const rows: Partial<MatchRow>[] = [];
          for (const row of store.values()) {
            if (row.userId === args.where.userId && idSet.has(row.jobId)) {
              if (!args.select) {
                rows.push({ ...row });
              } else {
                const projected: Record<string, unknown> = {};
                for (const [key, include] of Object.entries(args.select)) {
                  if (include) {
                    projected[key] = row[key as keyof MatchRow];
                  }
                }
                rows.push(projected as Partial<MatchRow>);
              }
            }
          }
          return rows;
        }
      ),
      createMany: vi.fn(
        async (args: { data: MatchRow[]; skipDuplicates?: boolean }) => {
          let inserted = 0;
          for (const row of args.data) {
            const key = `${row.userId}:${row.jobId}`;
            if (store.has(key)) {
              if (args.skipDuplicates) {
                continue;
              }
              throw new Error(`Unique constraint violation for ${key}`);
            }
            store.set(key, { ...row });
            inserted += 1;
          }
          return { count: inserted };
        }
      ),
      update: vi.fn(
        async (args: {
          where: { userId_jobId: { userId: string; jobId: string } };
          data: Partial<MatchRow>;
        }) => {
          const { userId, jobId } = args.where.userId_jobId;
          const key = `${userId}:${jobId}`;
          const existing = store.get(key);
          if (!existing) {
            throw new Error(`Record not found for ${key}`);
          }
          const updated: MatchRow = { ...existing, ...args.data };
          store.set(key, updated);
          return updated;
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
    txMock: tx,
    prismaMock: {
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
    },
    withUserDbMock: vi.fn(
      async (userId: string, fn: (txArg: typeof tx) => Promise<unknown>) => {
        void userId;
        return fn(tx);
      }
    ),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: prismaMock,
  withUserDb: withUserDbMock,
  withUserDbFenced: vi.fn(
    async (
      userId: string,
      beforeRoleSwitch: (txArg: typeof prismaMock) => Promise<void>,
      fn: (txArg: typeof txMock) => Promise<unknown>
    ) => {
      await beforeRoleSwitch(prismaMock);
      return withUserDbMock(userId, fn);
    }
  ),
}));

import { runWorldwideDiscovery } from "@/services/discovery/engine";
import { calculateJobMatch } from "@/services/matching/matcher";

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

function seedDeterministicRow(
  profile: ReturnType<typeof makeProfile>,
  job: ReturnType<typeof makeDbJob>,
  overrides: Partial<MatchRow> = {}
): MatchRow {
  const breakdown = calculateJobMatch(
    {
      summary: profile.summary,
      skills: profile.skills,
      educations: profile.educations,
      experiences: profile.experiences,
      projects: profile.projects,
      preferences: profile.preferences,
    },
    {
      title: job.title,
      company: job.company,
      country: job.country,
      workMode: job.workMode,
      employmentType: job.employmentType,
      salaryMax: job.salaryMax,
      description: job.description,
      skills: job.skills,
      experienceLevel: job.experienceLevel,
      technicalSkills: job.requiredSkills,
    }
  );
  const row: MatchRow = {
    userId: profile.userId,
    jobId: job.id,
    overallScore: breakdown.overallScore,
    technicalSkillScore: breakdown.technicalSkillScore,
    educationScore: breakdown.educationScore,
    experienceScore: breakdown.experienceScore,
    projectScore: breakdown.projectScore,
    keywordScore: breakdown.keywordScore,
    matchedSkills: breakdown.matchedSkills,
    missingSkills: breakdown.missingSkills,
    relevantProjects: breakdown.relevantProjects,
    relevantExperiences: breakdown.relevantExperiences,
    gaps: breakdown.gaps,
    learningAreas: breakdown.learningAreas,
    explanation: breakdown.explanation,
    weightsUsed: { ...breakdown.weightsUsed },
    ...overrides,
  };
  jobMatchStore.set(`${profile.userId}:${job.id}`, row);
  return row;
}

describe("Stage 7F-D1 & 7F-D2 — Matching Correctness, AI Preservation, Error Reporting & Write Optimization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lockStore.reset();
    prismaMock.$queryRaw.mockImplementation(lockSql.$queryRaw);
    prismaMock.$executeRaw.mockImplementation(lockSql.$executeRaw);
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock)
    );
    jobMatchStore.clear();
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-7fd2" });
    prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-7fd2" });
    prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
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

    // Verify per-user transaction isolation and minimal prefetch select
    expect(withUserDbMock).toHaveBeenCalledTimes(1);
    expect(withUserDbMock).toHaveBeenCalledWith(USER_A, expect.any(Function));
    expect(txMock.jobMatch.findMany).toHaveBeenCalledTimes(1);
    const findArgs = txMock.jobMatch.findMany.mock.calls[0]?.[0];
    expect(findArgs).toBeDefined();
    expect(findArgs!.where).toEqual({
      userId: USER_A,
      jobId: { in: [JOB_EXISTING, JOB_EMPTY_AI, JOB_NEW] },
    });
    expect(findArgs!.select).not.toHaveProperty("explanation");
    expect(findArgs!.select).not.toHaveProperty("gaps");
    expect(findArgs!.select).not.toHaveProperty("learningAreas");

    // 1 batched createMany for JOB_NEW + 2 updates for changed existing rows
    expect(txMock.jobMatch.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.jobMatch.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ userId: USER_A, jobId: JOB_NEW })],
      skipDuplicates: true,
    });
    expect(txMock.jobMatch.update).toHaveBeenCalledTimes(2);

    // Legacy matchesCreated counts all processed matches (2 updates + 1 insert), skipping excluded company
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

  it("skips writes for unchanged existing matches even with reordered skill arrays and JSON keys (fewer DB writes than before)", async () => {
    const profile = makeProfile(USER_A);
    const jobs = [
      makeDbJob("00000000-0000-4000-8000-000000000001"),
      makeDbJob("00000000-0000-4000-8000-000000000002", { skills: ["TypeScript", "React"] }),
      makeDbJob("00000000-0000-4000-8000-000000000003", { skills: ["TypeScript", "Go"] }),
    ];

    // Seed exact deterministic values with reordered arrays, reordered JSON keys, and custom AI text
    for (const job of jobs) {
      const base = seedDeterministicRow(profile, job, {
        explanation: "Custom AI explanation that differs from deterministic text",
        gaps: ["Custom AI gap"],
        learningAreas: ["Custom AI learning area"],
      });
      jobMatchStore.set(`${USER_A}:${job.id}`, {
        ...base,
        matchedSkills: [...base.matchedSkills].reverse(),
        missingSkills: [...base.missingSkills].reverse(),
        weightsUsed: {
          keywords: base.weightsUsed.keywords!,
          projects: base.weightsUsed.projects!,
          education: base.weightsUsed.education!,
          experience: base.weightsUsed.experience!,
          technicalSkills: base.weightsUsed.technicalSkills!,
        },
      });
    }

    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(jobs);
    prismaMock.profile.findMany.mockResolvedValueOnce([profile]);

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [{ name: "TEST_SOURCE", fetchJobs: async () => [] }],
    });

    // Previously: 3 sequential upserts. Now: 1 findMany read + 0 writes!
    expect(txMock.jobMatch.findMany).toHaveBeenCalledTimes(1);
    expect(txMock.jobMatch.createMany).not.toHaveBeenCalled();
    expect(txMock.jobMatch.update).not.toHaveBeenCalled();

    // Legacy matchesCreated still reports all 3 processed pairs
    expect(summary.status).toBe("COMPLETED");
    expect(summary.matchesCreated).toBe(3);

    // AI fields remain untouched
    for (const job of jobs) {
      const stored = jobMatchStore.get(`${USER_A}:${job.id}`)!;
      expect(stored.explanation).toBe("Custom AI explanation that differs from deterministic text");
      expect(stored.gaps).toEqual(["Custom AI gap"]);
      expect(stored.learningAreas).toEqual(["Custom AI learning area"]);
    }
  });

  it("batches multiple new matches into a single user-scoped createMany call with skipDuplicates and handles concurrent conflicts safely", async () => {
    const profile = makeProfile(USER_A);
    const jobs = Array.from({ length: 5 }, (_, i) =>
      makeDbJob(`00000000-0000-4000-8000-00000000001${i}`, {
        skills: ["TypeScript", i % 2 === 0 ? "React" : "Docker"],
      })
    );

    const conflictJob = jobs[2]!;
    const concurrentWinnerExplanation = "Concurrent run AI explanation must not be overwritten";

    // Simulate another worker inserting conflictJob right before createMany executes
    txMock.jobMatch.createMany.mockImplementationOnce(async (args) => {
      jobMatchStore.set(`${USER_A}:${conflictJob.id}`, {
        ...args.data[2]!,
        explanation: concurrentWinnerExplanation,
        gaps: ["Concurrent gap"],
        learningAreas: ["Concurrent learning"],
      });
      let inserted = 0;
      for (const row of args.data) {
        const key = `${row.userId}:${row.jobId}`;
        if (jobMatchStore.has(key)) {
          if (args.skipDuplicates) continue;
          throw new Error(`Unique constraint violation for ${key}`);
        }
        jobMatchStore.set(key, { ...row });
        inserted += 1;
      }
      return { count: inserted };
    });

    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(jobs);
    prismaMock.profile.findMany.mockResolvedValueOnce([profile]);

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [{ name: "TEST_SOURCE", fetchJobs: async () => [] }],
    });

    expect(txMock.jobMatch.findMany).toHaveBeenCalledTimes(1);
    expect(txMock.jobMatch.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.jobMatch.update).not.toHaveBeenCalled();

    const createArgs = txMock.jobMatch.createMany.mock.calls[0]?.[0];
    expect(createArgs).toBeDefined();
    expect(createArgs!.skipDuplicates).toBe(true);
    expect(createArgs!.data).toHaveLength(5);
    expect(createArgs!.data.every((row: MatchRow) => row.userId === USER_A)).toBe(true);

    // Concurrent conflict skipped cleanly without corrupting winner or failing the run
    expect(summary.status).toBe("COMPLETED");
    expect(summary.matchesCreated).toBe(5);
    expect(jobMatchStore.size).toBe(5);
    expect(jobMatchStore.get(`${USER_A}:${conflictJob.id}`)?.explanation).toBe(
      concurrentWinnerExplanation
    );
  });

  it("isolates per-user matching failures, prevents overcounting on rollback, emits safe MATCH_USER error/warning, and continues subsequent users as PARTIAL", async () => {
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
      .mockImplementationOnce(async (_userId, fn) => fn(txMock));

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
    const runUpdateData = prismaMock.discoveryRun.updateMany.mock.calls[0]?.[0]?.data;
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

    const runErrors = prismaMock.discoveryRun.updateMany.mock.calls[0]?.[0]?.data?.errors;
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

  it("does not overcount matchesCreated when an update fails inside a user transaction", async () => {
    const profileA = makeProfile(USER_A);
    const profileB = makeProfile(USER_B);
    const job = makeDbJob(JOB_EXISTING);

    seedDeterministicRow(profileA, job, { overallScore: 1 }); // outdated -> triggers update

    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([job]);
    prismaMock.profile.findMany.mockResolvedValueOnce([profileA, profileB]);

    txMock.jobMatch.update.mockRejectedValueOnce(new Error("Simulated update failure"));

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [{ name: "TEST_SOURCE", fetchJobs: async () => [] }],
    });

    // Only User B's committed transaction counts
    expect(summary.matchesCreated).toBe(1);
    expect(summary.status).toBe("PARTIAL");
    expect(jobMatchStore.has(`${USER_B}:${JOB_EXISTING}`)).toBe(true);
  });
});
