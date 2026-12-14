import { prisma, withUserDb } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { calculateJobMatch } from "@/services/matching/matcher";
import { remotiveAdapter } from "./adapters/remotive";
import { arbeitnowAdapter } from "./adapters/arbeitnow";
import { remoteOkAdapter } from "./adapters/remoteok";
import {
  ashbyAdapter,
  greenhouseAdapter,
  leverAdapter,
  smartRecruitersAdapter,
  workableAdapter,
} from "./adapters/ats-public";
import type { JobSourceAdapter, NormalizedJob } from "./types";

const DEFAULT_ADAPTERS: JobSourceAdapter[] = [
  remotiveAdapter,
  arbeitnowAdapter,
  remoteOkAdapter,
  greenhouseAdapter,
  leverAdapter,
  ashbyAdapter,
  workableAdapter,
  smartRecruitersAdapter,
];

export interface DiscoveryRunSummary {
  runId: string;
  status: string;
  sourcesQueried: number;
  jobsFound: number;
  newJobs: number;
  expiredRemoved: number;
  matchesCreated: number;
  sourceStatuses: Record<string, { status: string; count: number; error?: string }>;
}

function normalizeApplicationUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref"].forEach((p) =>
      parsed.searchParams.delete(p)
    );
    return `${parsed.origin}${parsed.pathname}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

export function deduplicateJobs(jobs: NormalizedJob[]): NormalizedJob[] {
  const seen = new Set<string>();
  const result: NormalizedJob[] = [];
  for (const job of jobs) {
    const key = `${job.source}:${job.sourceId}`;
    const titleCompanyLocKey = `${job.title.trim().toLowerCase()}::${job.company.trim().toLowerCase()}::${(job.location ?? "").trim().toLowerCase()}`;
    const normUrl = normalizeApplicationUrl(job.applicationUrl);
    const urlTitleKey = normUrl ? `${normUrl}::${job.title.trim().toLowerCase()}` : null;
    if (seen.has(key) || seen.has(titleCompanyLocKey) || (urlTitleKey && seen.has(urlTitleKey))) {
      continue;
    }
    seen.add(key);
    seen.add(titleCompanyLocKey);
    if (urlTitleKey) seen.add(urlTitleKey);
    result.push(job);
  }
  return result;
}

export async function runWorldwideDiscovery(options: {
  triggeredBy: "CRON" | "MANUAL";
  targetUserId?: string;
  adapters?: JobSourceAdapter[];
}): Promise<DiscoveryRunSummary> {
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
  const activeRun = await prisma.discoveryRun.findFirst({
    where: {
      status: "RUNNING",
      startedAt: { gte: tenMinutesAgo },
    },
    orderBy: { startedAt: "desc" },
  });

  if (activeRun) {
    throw new Error("A discovery run is already in progress. Please wait a few minutes.");
  }

  const adapters = options.adapters ?? DEFAULT_ADAPTERS;
  const run = await prisma.discoveryRun.create({
    data: {
      triggeredBy: options.triggeredBy,
      status: "RUNNING",
      sourcesQueried: adapters.length,
    },
  });

  try {
  const sourceStatuses: Record<string, { status: string; count: number; error?: string }> = {};
  const errors: Array<{ source: string; message: string }> = [];
  const collected: NormalizedJob[] = [];

  const settled = await Promise.allSettled(adapters.map((a) => a.fetchJobs()));
  settled.forEach((res, idx) => {
    const adapter = adapters[idx]!;
    if (res.status === "fulfilled") {
      sourceStatuses[adapter.name] = { status: "OK", count: res.value.length };
      collected.push(...res.value);
    } else {
      const msg = res.reason instanceof Error ? res.reason.message : "Unknown source error";
      sourceStatuses[adapter.name] = { status: "ERROR", count: 0, error: msg };
      errors.push({ source: adapter.name, message: msg });
      logger.warn("Discovery adapter failed", { source: adapter.name, error: msg });
    }
  });

  const deduped = deduplicateJobs(collected);
  let newJobs = 0;

  // Batch-fetch existing (source, sourceId) pairs to avoid N+1 existence checks
  const existingKeys = new Set(
    (
      await prisma.job.findMany({
        where: {
          isPublic: true,
          source: { in: Array.from(new Set(deduped.map((j) => j.source))) },
        },
        select: { source: true, sourceId: true },
      })
    ).map((j) => `${j.source}:${j.sourceId ?? ""}`)
  );

  // Upsert normalized public jobs
  for (const job of deduped) {
    try {
      const existed = existingKeys.has(`${job.source}:${job.sourceId}`);

      await prisma.job.upsert({
        where: { source_sourceId: { source: job.source, sourceId: job.sourceId } },
        update: {
          title: job.title,
          company: job.company,
          country: job.country,
          city: job.city,
          location: job.location,
          workMode: job.workMode,
          employmentType: job.employmentType,
          experienceLevel: job.experienceLevel,
          salaryRange: job.salaryRange,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          currency: job.currency,
          description: job.description,
          applicationUrl: job.applicationUrl,
          atsPlatform: job.atsPlatform,
          skills: job.skills,
          requiredSkills: job.requiredSkills,
          preferredSkills: job.preferredSkills,
          postedAt: job.postedAt,
          expiresAt: job.expiresAt,
          lastVerifiedAt: new Date(),
          isExpired: false,
        },
        create: {
          userId: null,
          isPublic: true,
          title: job.title,
          company: job.company,
          country: job.country,
          city: job.city,
          location: job.location,
          workMode: job.workMode,
          employmentType: job.employmentType,
          experienceLevel: job.experienceLevel,
          salaryRange: job.salaryRange,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          currency: job.currency,
          description: job.description,
          applicationUrl: job.applicationUrl,
          atsPlatform: job.atsPlatform,
          source: job.source,
          sourceId: job.sourceId,
          skills: job.skills,
          requiredSkills: job.requiredSkills,
          preferredSkills: job.preferredSkills,
          postedAt: job.postedAt,
          expiresAt: job.expiresAt,
          lastVerifiedAt: new Date(),
        },
      });

      if (!existed) newJobs++;
    } catch {
      // Skip malformed individual job without aborting batch
    }
  }

  // Mark expired or stale (>30 days unverified) public jobs
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const expiredRes = await prisma.job.updateMany({
    where: {
      isPublic: true,
      isExpired: false,
      OR: [
        { expiresAt: { lt: new Date() } },
        { lastVerifiedAt: { lt: thirtyDaysAgo } },
      ],
    },
    data: { isExpired: true },
  });

  // Match recent active public jobs against enabled users
  const recentPublicJobs = await prisma.job.findMany({
    where: { isPublic: true, isExpired: false },
    orderBy: { createdAt: "desc" },
    take: 60,
  });

  const profiles = await prisma.profile.findMany({
    where: options.targetUserId
      ? { userId: options.targetUserId }
      : {
          OR: [
            { preferences: { is: { discoveryEnabled: true } } },
            { preferences: { is: null } },
          ],
        },
    include: {
      skills: true,
      educations: true,
      experiences: true,
      projects: true,
      preferences: true,
    },
  });

  let matchesCreated = 0;

  for (const profile of profiles) {
    try {
      await withUserDb(profile.userId, async (tx) => {
        for (const job of recentPublicJobs) {
          const prefs = profile.preferences;
          if (
            prefs?.excludedCompanies?.some(
              (c) => c.toLowerCase() === job.company.toLowerCase()
            )
          ) {
            continue;
          }

          const breakdown = calculateJobMatch(
            {
              summary: profile.summary,
              skills: profile.skills,
              educations: profile.educations,
              experiences: profile.experiences,
              projects: profile.projects,
              preferences: prefs,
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

          await tx.jobMatch.upsert({
            where: { userId_jobId: { userId: profile.userId, jobId: job.id } },
            update: {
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
              weightsUsed: breakdown.weightsUsed as object,
            },
            create: {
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
              weightsUsed: breakdown.weightsUsed as object,
            },
          });
          matchesCreated++;
        }

        if (newJobs > 0) {
          const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
          const recentNotif = await tx.notification.findFirst({
            where: {
              userId: profile.userId,
              title: "Daily Job Discovery Complete",
              createdAt: { gte: twelveHoursAgo },
            },
          });
          if (!recentNotif) {
            await tx.notification.create({
              data: {
                userId: profile.userId,
                title: "Daily Job Discovery Complete",
                message: `Discovered ${newJobs} new worldwide opportunities and updated your personalized compatibility scores.`,
              },
            });
          }
        }
      });
    } catch {
      // Isolate per-user matching errors
    }
  }

  const finalStatus =
    errors.length === 0
      ? "COMPLETED"
      : deduped.length > 0
      ? "PARTIAL"
      : "FAILED";

  await prisma.discoveryRun.update({
    where: { id: run.id },
    data: {
      status: finalStatus,
      jobsFound: deduped.length,
      newJobs,
      expiredRemoved: expiredRes.count,
      matchesCreated,
      sourceStatuses: sourceStatuses as object,
      errors: errors as object,
      finishedAt: new Date(),
    },
  });

  return {
    runId: run.id,
    status: finalStatus,
    sourcesQueried: adapters.length,
    jobsFound: deduped.length,
    newJobs,
    expiredRemoved: expiredRes.count,
    matchesCreated,
    sourceStatuses,
  };
  } catch (err) {
    await prisma.discoveryRun
      .update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          errors: [
            {
              source: "ENGINE",
              message: err instanceof Error ? err.message : "Discovery run failed unexpectedly",
            },
          ],
        },
      })
      .catch(() => {});
    throw err;
  }
}
