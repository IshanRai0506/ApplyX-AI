import { beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import { createMockLockSqlHandlers, createMockLockStore } from "../helpers/mock-discovery-lock";

const lockStore = createMockLockStore();
const lockSql = createMockLockSqlHandlers(lockStore);
import {
  calculateJobMatch,
  calculatePreparedJobMatch,
  prepareCandidateMatchProfile,
  prepareJobMatchTarget,
  type CandidateMatchProfile,
  type JobMatchTarget,
} from "@/services/matching/matcher";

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

const { prismaMock, withUserDbMock, jobMatchStore, notifStore, txMock } = vi.hoisted(() => {
  const matches = new Map<string, MatchRow>();
  const notifs: Array<{ userId: string; title: string; message: string; createdAt: Date }> = [];

  const tx = {
    jobMatch: {
      findMany: vi.fn(
        async (args: { where: { userId: string; jobId: { in: string[] } } }) => {
          const ids = new Set(args.where.jobId.in);
          return Array.from(matches.values()).filter(
            (m) => m.userId === args.where.userId && ids.has(m.jobId)
          );
        }
      ),
      createMany: vi.fn(async (args: { data: MatchRow[]; skipDuplicates?: boolean }) => {
        let count = 0;
        for (const row of args.data) {
          const key = `${row.userId}:${row.jobId}`;
          if (matches.has(key)) {
            if (args.skipDuplicates) continue;
            throw new Error(`Duplicate ${key}`);
          }
          matches.set(key, { ...row });
          count++;
        }
        return { count };
      }),
      update: vi.fn(
        async (args: {
          where: { userId_jobId: { userId: string; jobId: string } };
          data: Partial<MatchRow>;
        }) => {
          const { userId, jobId } = args.where.userId_jobId;
          const key = `${userId}:${jobId}`;
          const prev = matches.get(key)!;
          const next = { ...prev, ...args.data };
          matches.set(key, next);
          return next;
        }
      ),
    },
    notification: {
      findFirst: vi.fn(
        async (args: {
          where: { userId: string; title: string; createdAt: { gte: Date } };
        }) =>
          notifs.find(
            (n) =>
              n.userId === args.where.userId &&
              n.title === args.where.title &&
              n.createdAt >= args.where.createdAt.gte
          ) ?? null
      ),
      create: vi.fn(
        async (args: { data: { userId: string; title: string; message: string } }) => {
          const row = { ...args.data, createdAt: new Date() };
          notifs.push(row);
          return { id: `notif-${notifs.length}`, ...row };
        }
      ),
    },
  };

  return {
    jobMatchStore: matches,
    notifStore: notifs,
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

function uuid(prefix: string, index: number): string {
  return `${prefix}-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function makeProfileRow(index: number, preferences: null | Record<string, unknown> = {}) {
  return {
    id: uuid("00000000", index),
    userId: uuid("11111111", index),
    summary: "Software engineer skilled in TypeScript and PostgreSQL.",
    skills: [{ name: "TypeScript", category: "TECHNICAL" }],
    educations: [{ institution: "IIT", degree: "B.Tech", fieldOfStudy: "CS" }],
    experiences: [
      {
        company: "Acme",
        title: "Engineer",
        description: "Built TypeScript APIs",
        highlights: [],
      },
    ],
    projects: [
      {
        name: "Portal",
        description: "Web app",
        technologies: ["TypeScript"],
        highlights: [],
      },
    ],
    preferences:
      preferences === null
        ? null
        : {
            excludedCompanies: [],
            preferredWorkModes: [],
            preferredEmployment: [],
            targetSalaryMin: null,
            excludedKeywords: [],
            preferredCompanies: [],
            ...preferences,
          },
  };
}

function makeDbJob(id: string) {
  return {
    id,
    title: "Software Engineer",
    company: "GoodCorp",
    country: "India",
    workMode: "REMOTE",
    employmentType: "FULL_TIME",
    salaryMax: 1500000,
    description: "TypeScript and PostgreSQL engineering role.",
    skills: ["TypeScript", "PostgreSQL"],
    requiredSkills: [],
    experienceLevel: "ENTRY" as const,
  };
}

function makeNormalizedNewJob(sourceId: string) {
  return {
    title: "Backend Engineer",
    company: "FreshCo",
    country: "India",
    city: "Bengaluru",
    location: "Bengaluru, India",
    workMode: "ONSITE" as const,
    employmentType: "FULL_TIME" as const,
    experienceLevel: "ENTRY" as const,
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    currency: null,
    requiredSkills: ["TypeScript"],
    preferredSkills: [],
    skills: ["TypeScript"],
    description: "Fresh backend role in Bengaluru using TypeScript.",
    postedAt: new Date("2026-12-20T00:00:00.000Z"),
    expiresAt: null,
    applicationUrl: `https://example.com/jobs/${sourceId}`,
    atsPlatform: "GREENHOUSE",
    source: "GREENHOUSE",
    sourceId,
  };
}

describe("Stage 7F-D3 — Keyset Profile Pagination, Projections, Prepared Matching & Notification Isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lockStore.reset();
    prismaMock.$queryRaw.mockImplementation(lockSql.$queryRaw);
    prismaMock.$executeRaw.mockImplementation(lockSql.$executeRaw);
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
      fn(prismaMock)
    );
    prismaMock.discoveryRun.updateMany.mockResolvedValue({ count: 1 });
    jobMatchStore.clear();
    notifStore.length = 0;
    withUserDbMock.mockImplementation(async (userId: string, fn: (txArg: typeof txMock) => Promise<unknown>) => {
      void userId;
      return fn(txMock);
    });
    txMock.notification.findFirst.mockImplementation(
      async (args: {
        where: { userId: string; title: string; createdAt: { gte: Date } };
      }) =>
        notifStore.find(
          (n) =>
            n.userId === args.where.userId &&
            n.title === args.where.title &&
            n.createdAt >= args.where.createdAt.gte
        ) ?? null
    );
    txMock.notification.create.mockImplementation(
      async (args: { data: { userId: string; title: string; message: string } }) => {
        const row = { ...args.data, createdAt: new Date() };
        notifStore.push(row);
        return { id: `notif-${notifStore.length}`, ...row };
      }
    );
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-7fd3" });
    prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-7fd3" });
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.upsert.mockImplementation(async (args) => ({
      id: `new-${args.where.source_sourceId.sourceId}`,
    }));
  });

  it("paginates 55 profiles across 3 keyset batches (25, 25, 5), includes preferences=null, isolates failure in batch 1, and applies minimal PII-free projections", async () => {
    const allProfiles = Array.from({ length: 55 }, (_, i) =>
      makeProfileRow(i + 1, i === 54 ? null : {})
    );

    prismaMock.profile.findMany
      .mockResolvedValueOnce(allProfiles.slice(0, 25))
      .mockResolvedValueOnce(allProfiles.slice(25, 50))
      .mockResolvedValueOnce(allProfiles.slice(50, 55));

    const job = makeDbJob(uuid("aaaaaaaa", 1));
    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([job]); // recentPublicJobs

    // Fail the 3rd profile in batch 1; all remaining 54 should still complete
    const failingUserId = allProfiles[2]!.userId;
    withUserDbMock.mockImplementation(async (userId, fn) => {
      if (userId === failingUserId) {
        throw new Error("Simulated batch 1 user error");
      }
      return fn(txMock);
    });

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [{ name: "TEST", fetchJobs: async () => [] }],
    });

    // 3 keyset batches: 25, 25, 5
    expect(prismaMock.profile.findMany).toHaveBeenCalledTimes(3);
    const call0 = prismaMock.profile.findMany.mock.calls[0]?.[0];
    const call1 = prismaMock.profile.findMany.mock.calls[1]?.[0];
    const call2 = prismaMock.profile.findMany.mock.calls[2]?.[0];

    expect(call0.orderBy).toEqual({ id: "asc" });
    expect(call0.take).toBe(25);
    expect(call0.where.OR).toEqual([
      { preferences: { is: { discoveryEnabled: true } } },
      { preferences: { is: null } },
    ]);
    expect(call0.where).not.toHaveProperty("id");

    expect(call1.where.id).toEqual({ gt: allProfiles[24]!.id });
    expect(call1.orderBy).toEqual({ id: "asc" });
    expect(call1.take).toBe(25);

    expect(call2.where.id).toEqual({ gt: allProfiles[49]!.id });
    expect(call2.orderBy).toEqual({ id: "asc" });
    expect(call2.take).toBe(25);

    // Minimal profile projection (no PII)
    expect(Object.keys(call0.select).sort()).toEqual([
      "educations",
      "experiences",
      "id",
      "preferences",
      "projects",
      "skills",
      "summary",
      "userId",
    ]);
    expect(call0.select).not.toHaveProperty("email");
    expect(call0.select).not.toHaveProperty("phone");
    expect(call0.select).not.toHaveProperty("fullName");
    expect(Object.keys(call0.select.preferences.select).sort()).toEqual([
      "excludedCompanies",
      "excludedKeywords",
      "preferredCompanies",
      "preferredEmployment",
      "preferredWorkModes",
      "targetSalaryMin",
    ]);

    // Minimal 11-field job projection
    const recentJobsCall = prismaMock.job.findMany.mock.calls[1]?.[0];
    expect(recentJobsCall.take).toBe(60);
    expect(recentJobsCall.orderBy).toEqual({ createdAt: "desc" });
    expect(Object.keys(recentJobsCall.select).sort()).toEqual([
      "company",
      "country",
      "description",
      "employmentType",
      "experienceLevel",
      "id",
      "requiredSkills",
      "salaryMax",
      "skills",
      "title",
      "workMode",
    ]);

    // No duplicates, no skips, preferences=null profile included, failure isolated
    expect(withUserDbMock).toHaveBeenCalledTimes(55);
    expect(summary.matchesCreated).toBe(54);
    expect(summary.status).toBe("PARTIAL");
    expect(jobMatchStore.has(`${failingUserId}:${job.id}`)).toBe(false);
    expect(jobMatchStore.has(`${allProfiles[54]!.userId}:${job.id}`)).toBe(true);
  });

  it("uses one targeted query without pagination for targetUserId and skips recentPublicJobs when no eligible profiles exist", async () => {
    const target = makeProfileRow(1);
    prismaMock.profile.findMany.mockResolvedValueOnce([target]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeDbJob(uuid("aaaaaaaa", 1))]);

    await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      targetUserId: target.userId,
      adapters: [{ name: "TEST", fetchJobs: async () => [] }],
    });

    expect(prismaMock.profile.findMany).toHaveBeenCalledTimes(1);
    const call = prismaMock.profile.findMany.mock.calls[0]?.[0];
    expect(call.where).toEqual({ userId: target.userId });
    expect(call.take).toBe(1);
    expect(call.select).not.toHaveProperty("email");

    // Zero eligible profiles -> recentPublicJobs query skipped entirely
    vi.clearAllMocks();
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-empty" });
    prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-empty" });
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.profile.findMany.mockResolvedValueOnce([]);
    prismaMock.job.findMany.mockResolvedValueOnce([]); // existingPublicJobs only

    await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [{ name: "TEST", fetchJobs: async () => [] }],
    });

    expect(prismaMock.job.findMany).toHaveBeenCalledTimes(1);
  });

  it("produces exact output parity between calculateJobMatch and prepared helpers without mutating shared prepared job state", () => {
    const jobTargets: JobMatchTarget[] = [
      {
        title: "Full-Stack Software Engineer",
        company: "Acme Corp",
        workMode: "REMOTE",
        employmentType: "FULL_TIME",
        salaryMax: 1200000,
        description: "Build web apps with TypeScript, React, PostgreSQL, and legacy PHP.",
        skills: ["TypeScript", "React", "Docker"],
        technicalSkills: ["PostgreSQL", "TypeScript"],
        softSkills: ["Communication"],
        keywords: ["REST", "Agile"],
        experienceLevel: "ENTRY" as const,
        educationRequirements: "Computer Science",
      },
      {
        title: "Senior Staff Architect",
        company: "BlockedCo",
        workMode: "ONSITE",
        employmentType: "CONTRACT",
        salaryMax: 800000,
        description: "Lead distributed Go and Kubernetes architecture.",
        skills: ["Go", "Kubernetes"],
        experienceLevel: "SENIOR",
      },
    ];

    const profiles: CandidateMatchProfile[] = [
      // Full profile with preferences (preferred/excluded companies, keywords, mode, salary)
      {
        summary: "Full-stack developer focused on REST APIs and Communication.",
        skills: [
          { name: "TypeScript", category: "TECHNICAL" },
          { name: "React", category: "TECHNICAL" },
          { name: "PostgreSQL", category: "TECHNICAL" },
        ],
        educations: [
          { institution: "NIT", degree: "B.Tech", fieldOfStudy: "Computer Science" },
        ],
        experiences: [
          {
            company: "TechCo",
            title: "Software Engineer",
            description: "Built React and TypeScript dashboards",
            highlights: ["Improved latency"],
          },
        ],
        projects: [
          {
            name: "ApplyX",
            description: "Job board",
            technologies: ["TypeScript", "PostgreSQL"],
            highlights: ["Docker compose"],
          },
        ],
        preferences: {
          excludedCompanies: ["BlockedCo"],
          preferredCompanies: ["Acme Corp"],
          excludedKeywords: ["PHP"],
          preferredWorkModes: ["HYBRID"],
          preferredEmployment: ["FULL_TIME"],
          targetSalaryMin: 1000000,
        },
      },
      // Partial profile (no experience, no projects)
      {
        summary: null,
        skills: [{ name: "Go", category: "TECHNICAL" }],
        educations: [{ institution: "State Univ", degree: "BCA", fieldOfStudy: null }],
        experiences: [],
        projects: [],
        preferences: null,
      },
      // Empty profile
      {
        skills: [],
        educations: [],
        experiences: [],
        projects: [],
      },
    ];

    const preparedJobs = jobTargets.map((j) => prepareJobMatchTarget(j));
    const snapshot = JSON.stringify(preparedJobs);

    for (const profile of profiles) {
      const preparedProfile = prepareCandidateMatchProfile(profile);
      for (let i = 0; i < jobTargets.length; i++) {
        const expected = calculateJobMatch(profile, jobTargets[i]!);
        const actual = calculatePreparedJobMatch(preparedProfile, preparedJobs[i]!);
        expect(actual).toEqual(expected);
      }
    }

    // Shared prepared jobs were never mutated across users
    expect(JSON.stringify(preparedJobs)).toBe(snapshot);
  });

  it("isolates notification failures from committed JobMatch rows, records sanitized MATCH_NOTIFICATION as PARTIAL, and continues subsequent users", async () => {
    const warnSpy = vi.spyOn(logger, "warn");
    const profileA = makeProfileRow(1);
    const profileB = makeProfileRow(2);
    const profileC = makeProfileRow(3);
    const job = makeDbJob(uuid("aaaaaaaa", 1));

    prismaMock.profile.findMany.mockResolvedValueOnce([profileA, profileB, profileC]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([]) // existingPublicJobs
      .mockResolvedValueOnce([job]); // recentPublicJobs

    // Fail notification create ONLY for User A with sensitive message + custom Error.name
    const sensitiveNotifErr = new Error(
      `token=secret123 user=${profileA.userId} INSERT INTO notifications`
    );
    sensitiveNotifErr.name = "CUSTOM_NOTIF_SECRET_ERR";

    txMock.notification.create
      .mockRejectedValueOnce(sensitiveNotifErr)
      .mockRejectedValueOnce(new TypeError("notif internal detail"))
      .mockResolvedValueOnce({ id: "notif-c", userId: profileC.userId, title: "Daily Job Discovery Complete", message: "ok", createdAt: new Date() });

    // Pre-seed User B? No, let User B fail with TypeError so we test allowlisted error type too; User C succeeds
    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [makeNormalizedNewJob("gh:new-1")],
        },
      ],
    });

    // Separate withUserDb call for matching + separate call for notification (3 users * 2 = 6)
    expect(withUserDbMock).toHaveBeenCalledTimes(6);

    // All 3 users' JobMatch rows stayed committed despite User A & B notification failures!
    expect(jobMatchStore.has(`${profileA.userId}:${job.id}`)).toBe(true);
    expect(jobMatchStore.has(`${profileB.userId}:${job.id}`)).toBe(true);
    expect(jobMatchStore.has(`${profileC.userId}:${job.id}`)).toBe(true);
    expect(summary.matchesCreated).toBe(3);
    expect(summary.status).toBe("PARTIAL");

    const runErrors = prismaMock.discoveryRun.updateMany.mock.calls[0]?.[0]?.data?.errors;
    expect(runErrors).toEqual([
      {
        source: "MATCH_NOTIFICATION",
        message: "Notification failed for a user (Error)",
      },
      {
        source: "MATCH_NOTIFICATION",
        message: "Notification failed for a user (TypeError)",
      },
    ]);

    expect(warnSpy).toHaveBeenCalledWith("Per-user discovery notification failed", {
      source: "MATCH_NOTIFICATION",
      errorType: "Error",
      reason: "User notification transaction failed",
    });

    const serialized = JSON.stringify({ runErrors, calls: warnSpy.mock.calls });
    for (const forbidden of [
      "secret123",
      "CUSTOM_NOTIF_SECRET_ERR",
      "INSERT INTO notifications",
      "notif internal detail",
      profileA.userId,
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("skips notification transaction when newJobs === 0, respects 12-hour dedup when newJobs > 0, and skips notification when matching failed", async () => {
    const profileA = makeProfileRow(1);
    const profileB = makeProfileRow(2);
    const job = makeDbJob(uuid("aaaaaaaa", 1));

    // 1. newJobs === 0 -> only matching withUserDb call (1 call, NO notification lookup)
    prismaMock.profile.findMany.mockResolvedValueOnce([profileA]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([job]);

    await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [{ name: "TEST", fetchJobs: async () => [] }],
    });

    expect(withUserDbMock).toHaveBeenCalledTimes(1);
    expect(txMock.notification.findFirst).not.toHaveBeenCalled();
    expect(txMock.notification.create).not.toHaveBeenCalled();

    // 2. newJobs > 0 with existing recent notification -> 12h dedup prevents duplicate create
    //    AND User B matching failure skips notification tx for User B
    vi.clearAllMocks();
    prismaMock.discoveryRun.findFirst.mockResolvedValue(null);
    prismaMock.discoveryRun.create.mockResolvedValue({ id: "run-dedup" });
    prismaMock.discoveryRun.update.mockResolvedValue({ id: "run-dedup" });
    prismaMock.job.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.job.upsert.mockResolvedValueOnce({ id: "new-j1" });
    prismaMock.profile.findMany.mockResolvedValueOnce([profileA, profileB]);
    prismaMock.job.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([job]);

    notifStore.push({
      userId: profileA.userId,
      title: "Daily Job Discovery Complete",
      message: "Earlier run",
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2h ago (within 12h)
    });

    withUserDbMock.mockImplementation(async (userId, fn) => {
      if (userId === profileB.userId) {
        throw new Error("Matching tx failed");
      }
      return fn(txMock);
    });

    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      adapters: [
        {
          name: "GREENHOUSE",
          fetchJobs: async () => [makeNormalizedNewJob("gh:dedup-1")],
        },
      ],
    });

    // User A: matching tx + notif tx (deduped, 0 creates). User B: matching tx failed -> no notif tx!
    expect(withUserDbMock).toHaveBeenCalledTimes(3);
    expect(txMock.notification.findFirst).toHaveBeenCalledTimes(1);
    expect(txMock.notification.create).not.toHaveBeenCalled();
    expect(summary.matchesCreated).toBe(1);
    expect(summary.status).toBe("PARTIAL");
  });
});
