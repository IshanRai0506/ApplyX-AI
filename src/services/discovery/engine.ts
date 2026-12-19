import { prisma, withUserDb } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  computeCanonicalJobKey,
  normalizeApplicationUrl,
  normalizeJobTitle,
} from "@/lib/jobs/normalization";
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
import {
  inferExperienceLevel,
  stripHtml,
  type AdapterResult,
  type AdapterStatus,
  type BoardDiagnostic,
  type JobSourceAdapter,
  type NormalizedJob,
} from "./types";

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

export interface SourceStatusEntry {
  status: AdapterStatus | string;
  count: number;
  error?: string;
  boardErrors?: BoardDiagnostic[];
}

export interface DiscoveryRunSummary {
  runId: string;
  status: string;
  sourcesQueried: number;
  jobsFound: number;
  newJobs: number;
  expiredRemoved: number;
  matchesCreated: number;
  sourceStatuses: Record<string, SourceStatusEntry>;
}

export function deduplicateJobs(jobs: NormalizedJob[]): NormalizedJob[] {
  const seen = new Set<string>();
  const result: NormalizedJob[] = [];
  for (const job of jobs) {
    const key = `${job.source}:${job.sourceId}`;
    const canonicalKey = `canon:${computeCanonicalJobKey(job)}`;
    const normUrl = normalizeApplicationUrl(job.applicationUrl);
    const urlTitleKey = normUrl ? `url:${normUrl}::${normalizeJobTitle(job.title)}` : null;
    if (seen.has(key) || seen.has(canonicalKey) || (urlTitleKey && seen.has(urlTitleKey))) {
      continue;
    }
    seen.add(key);
    seen.add(canonicalKey);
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
  const sourceStatuses: Record<string, SourceStatusEntry> = {};
  const errors: Array<{ source: string; message: string }> = [];
  const collected: NormalizedJob[] = [];

  const settled = await Promise.allSettled(
    adapters.map(async (adapter): Promise<AdapterResult> => {
      if (adapter.fetchJobsWithMeta) {
        return adapter.fetchJobsWithMeta();
      }
      const jobs = await adapter.fetchJobs();
      return { jobs, status: "OK" };
    })
  );

  let hasOkOrPartialSuccess = false;
  settled.forEach((res, idx) => {
    const adapter = adapters[idx]!;
    if (res.status === "fulfilled") {
      const outcome = res.value;
      sourceStatuses[adapter.name] = {
        status: outcome.status,
        count: outcome.jobs.length,
        ...(outcome.error ? { error: outcome.error } : {}),
        ...(outcome.boardErrors?.length ? { boardErrors: outcome.boardErrors } : {}),
      };
      collected.push(...outcome.jobs);
      if (outcome.status === "OK" || outcome.status === "PARTIAL") {
        hasOkOrPartialSuccess = true;
      }
      if (outcome.status === "ERROR" || outcome.status === "PARTIAL") {
        const msg = outcome.error ?? "Source reported partial/error status";
        errors.push({ source: adapter.name, message: msg });
        logger.warn("Discovery adapter reported errors", {
          source: adapter.name,
          status: outcome.status,
          error: msg,
        });
      }
    } else {
      const msg = res.reason instanceof Error ? res.reason.message : "Unknown source error";
      sourceStatuses[adapter.name] = { status: "ERROR", count: 0, error: msg };
      errors.push({ source: adapter.name, message: msg });
      logger.warn("Discovery adapter failed", { source: adapter.name, error: msg });
    }
  });

  const deduped = deduplicateJobs(collected);
  let newJobs = 0;

  // Batch-fetch recent active public jobs (bounded to protect serverless memory) for source-specific and canonical deduplication
  const existingPublicJobs = await prisma.job.findMany({
    where: {
      isPublic: true,
      isExpired: false,
    },
    orderBy: { lastVerifiedAt: "desc" },
    take: 2000,
    select: {
      id: true,
      source: true,
      sourceId: true,
      title: true,
      company: true,
      country: true,
      city: true,
      location: true,
      workMode: true,
      applicationUrl: true,
      description: true,
    },
  });

  const bySourceKey = new Map<string, string>();
  const byCanonicalKey = new Map<string, string>();
  const byUrlTitleKey = new Map<string, string>();
  const existingDescById = new Map<string, string>();
  const existingTitleById = new Map<string, string>();

  for (const existing of existingPublicJobs) {
    if (existing.sourceId) {
      bySourceKey.set(`${existing.source}:${existing.sourceId}`, existing.id);
    }
    byCanonicalKey.set(computeCanonicalJobKey(existing), existing.id);
    const normUrl = normalizeApplicationUrl(existing.applicationUrl);
    if (normUrl) {
      byUrlTitleKey.set(`${normUrl}::${normalizeJobTitle(existing.title)}`, existing.id);
    }
    existingDescById.set(existing.id, existing.description ?? "");
    existingTitleById.set(existing.id, existing.title ?? "");
  }

  // Upsert or refresh normalized public jobs
  for (const job of deduped) {
    try {
      const sourceKey = `${job.source}:${job.sourceId}`;
      const canonicalKey = computeCanonicalJobKey(job);
      const normUrl = normalizeApplicationUrl(job.applicationUrl);
      const urlTitleKey = normUrl ? `${normUrl}::${normalizeJobTitle(job.title)}` : null;

      const sameSourceId = bySourceKey.get(sourceKey);
      const crossSourceId =
        !sameSourceId
          ? byCanonicalKey.get(canonicalKey) ?? (urlTitleKey ? byUrlTitleKey.get(urlTitleKey) : undefined)
          : undefined;

      if (crossSourceId) {
        const currentDesc = (existingDescById.get(crossSourceId) ?? "").trim();
        const currentTitle = (existingTitleById.get(crossSourceId) ?? job.title).trim();
        const cleanIncoming = stripHtml(job.description ?? "").slice(0, 15000);
        const isCurrentEmptyOrTitleOnly =
          currentDesc.length === 0 ||
          currentDesc.toLowerCase() === currentTitle.toLowerCase();
        const isCurrentIncomplete =
          currentDesc.length < 80 &&
          cleanIncoming.length >= Math.max(120, currentDesc.length * 2);
        const shouldUpgradeDesc =
          cleanIncoming.length >= 40 &&
          (isCurrentEmptyOrTitleOnly || isCurrentIncomplete);

        const upgradedExperience = shouldUpgradeDesc
          ? inferExperienceLevel(currentTitle, cleanIncoming)
          : undefined;

        // Cross-source duplicate of an active public job: refresh without creating a duplicate row or overwriting source provenance
        await prisma.job.update({
          where: { id: crossSourceId },
          data: {
            lastVerifiedAt: new Date(),
            isExpired: false,
            ...(shouldUpgradeDesc
              ? {
                  description: cleanIncoming,
                  ...(upgradedExperience ? { experienceLevel: upgradedExperience } : {}),
                }
              : {}),
            ...(job.salaryRange
              ? {
                  salaryRange: job.salaryRange,
                  salaryMin: job.salaryMin,
                  salaryMax: job.salaryMax,
                  currency: job.currency,
                }
              : {}),
          },
        });
        if (shouldUpgradeDesc) {
          existingDescById.set(crossSourceId, cleanIncoming);
        }
        continue;
      }

      const hasIncomingDescription = (job.description ?? "").trim().length > 0;

      const persisted = await prisma.job.upsert({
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
          ...(hasIncomingDescription ? { description: job.description } : {}),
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

      if (!sameSourceId) {
        newJobs++;
        if (persisted?.id) {
          bySourceKey.set(sourceKey, persisted.id);
          byCanonicalKey.set(canonicalKey, persisted.id);
          if (urlTitleKey) byUrlTitleKey.set(urlTitleKey, persisted.id);
        }
      }
    } catch {
      // Skip malformed individual job without aborting batch
    }
  }

  // Mark expired or stale (>30 days unverified) public jobs; never expire jobs from failed, partial, or unconfigured sources
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const protectedSources = Object.entries(sourceStatuses)
    .filter(
      ([, st]) =>
        st.status === "ERROR" || st.status === "PARTIAL" || st.status === "UNCONFIGURED"
    )
    .map(([name]) => name);
  const expiredRes = await prisma.job.updateMany({
    where: {
      isPublic: true,
      isExpired: false,
      OR: [
        { expiresAt: { lt: new Date() } },
        {
          lastVerifiedAt: { lt: thirtyDaysAgo },
          ...(protectedSources.length > 0 ? { source: { notIn: protectedSources } } : {}),
        },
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
      : deduped.length > 0 || hasOkOrPartialSuccess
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
