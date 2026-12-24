import { prisma, withUserDbFenced } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  acquireDiscoveryLock,
  assertLockOwnership,
  DiscoveryAlreadyRunningError,
  DiscoveryLeaseLostError,
  FENCED_USER_TX_OPTIONS,
  finalizeAndReleaseDiscoveryLock,
  renewDiscoveryLock,
  resolveDiscoveryLockConfig,
  runFencedDbWrite,
  type DiscoveryLockConfigInput,
} from "./lock";

export { DiscoveryAlreadyRunningError, DiscoveryLeaseLostError };
import {
  computeCanonicalJobKey,
  normalizeApplicationUrl,
  normalizeJobTitle,
} from "@/lib/jobs/normalization";
import { computeJobFilterMetadata } from "@/lib/jobs/location-and-category";
import {
  calculatePreparedJobMatch,
  prepareCandidateMatchProfile,
  prepareJobMatchTarget,
} from "@/services/matching/matcher";
import { remotiveAdapter } from "./adapters/remotive";
import { arbeitnowAdapter } from "./adapters/arbeitnow";
import { remoteOkAdapter } from "./adapters/remoteok";
import { himalayasAdapter } from "./adapters/himalayas";
import { jobicyAdapter } from "./adapters/jobicy";
import { weWorkRemotelyAdapter } from "./adapters/weworkremotely";
import { adzunaIndiaAdapter } from "./adapters/adzuna-india";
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
  type AdapterFetchContext,
  type AdapterResult,
  type AdapterStatus,
  type BoardDiagnostic,
  type JobSourceAdapter,
  type NormalizedJob,
} from "./types";

const PERSIST_CONCURRENCY = 4;
const PROFILE_BATCH_SIZE = 25;
const MAX_TIMEOUT_MS = 2_147_483_647;

const PROFILE_MATCH_SELECT = {
  id: true,
  userId: true,
  summary: true,
  skills: {
    select: {
      name: true,
      category: true,
    },
  },
  educations: {
    select: {
      institution: true,
      degree: true,
      fieldOfStudy: true,
    },
  },
  experiences: {
    select: {
      company: true,
      title: true,
      description: true,
      highlights: true,
    },
  },
  projects: {
    select: {
      name: true,
      description: true,
      technologies: true,
      highlights: true,
    },
  },
  preferences: {
    select: {
      excludedCompanies: true,
      preferredWorkModes: true,
      preferredEmployment: true,
      targetSalaryMin: true,
      excludedKeywords: true,
      preferredCompanies: true,
    },
  },
} as const;

const JOB_MATCH_SELECT = {
  id: true,
  title: true,
  company: true,
  country: true,
  workMode: true,
  employmentType: true,
  salaryMax: true,
  description: true,
  skills: true,
  requiredSkills: true,
  experienceLevel: true,
} as const;

const ALLOWED_REFRESH_ERROR_TYPES = new Set<string>([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "URIError",
  "EvalError",
  "AggregateError",
  "AbortError",
  "TimeoutError",
  "DiscoveryLeaseLostError",
  "PrismaClientKnownRequestError",
  "PrismaClientUnknownRequestError",
  "PrismaClientRustPanicError",
  "PrismaClientInitializationError",
  "PrismaClientValidationError",
]);

const ALLOWED_BOARD_ERROR_KINDS = new Set<string>([
  "HTTP_PERMANENT",
  "HTTP_TRANSIENT",
  "RATE_LIMITED",
  "TIMEOUT",
  "CANCELLED",
  "NETWORK",
  "INVALID_JSON",
  "UNEXPECTED",
]);

function getSafeErrorType(err: unknown): string {
  return err instanceof Error
    ? ALLOWED_REFRESH_ERROR_TYPES.has(err.name)
      ? err.name
      : "Error"
    : typeof err;
}

function getSafeBoardErrorMessage(kind: string, status?: number): string {
  switch (kind) {
    case "CANCELLED":
      return "Cancelled before board request completed";
    case "TIMEOUT":
      return "Board request timed out";
    case "NETWORK":
      return "Network request failed";
    case "INVALID_JSON":
      return "Invalid JSON response";
    case "HTTP_PERMANENT":
    case "HTTP_TRANSIENT":
    case "RATE_LIMITED":
      return status !== undefined ? `HTTP ${status}` : "HTTP error";
    default:
      return "Board processing failed";
  }
}

function sanitizeBoardDiagnostics(
  boardErrors?: BoardDiagnostic[]
): BoardDiagnostic[] | undefined {
  if (!boardErrors || boardErrors.length === 0) return undefined;
  return boardErrors.map((b) => {
    const safeKind = ALLOWED_BOARD_ERROR_KINDS.has(b.kind) ? b.kind : "UNEXPECTED";
    const safeStatus =
      typeof b.status === "number" &&
      Number.isInteger(b.status) &&
      b.status >= 100 &&
      b.status <= 599
        ? b.status
        : undefined;
    const safeBoard =
      typeof b.board === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(b.board)
        ? b.board
        : "unknown";
    return {
      board: safeBoard,
      kind: safeKind,
      ...(safeStatus !== undefined ? { status: safeStatus } : {}),
      message: getSafeBoardErrorMessage(safeKind, safeStatus),
    };
  });
}

function sanitizeAdapterOutcomeError(
  rawError: string | undefined,
  safeBoardErrors: BoardDiagnostic[] | undefined
): string | undefined {
  if (safeBoardErrors && safeBoardErrors.length > 0) {
    const summary = safeBoardErrors
      .slice(0, 3)
      .map((b) => `${b.board}: ${b.message}`)
      .join("; ");
    return safeBoardErrors.length > 3
      ? `${summary} (+${safeBoardErrors.length - 3} more)`
      : summary;
  }
  if (!rawError) return undefined;
  const httpMatch = rawError.match(/\bHTTP\s+([1-5]\d{2})\b/i);
  if (httpMatch?.[1]) return `HTTP ${httpMatch[1]}`;
  if (/\b(?:timed?\s*out|timeout)\b/i.test(rawError)) return "TIMEOUT";
  if (/\b(?:cancelled|canceled|aborted)\b/i.test(rawError)) return "CANCELLED";
  if (/\b(?:invalid json|invalid_json)\b/i.test(rawError)) return "INVALID_JSON";
  if (
    /\b(?:network|econnrefused|econnreset|enotfound|etimedout|fetch failed)\b/i.test(
      rawError
    )
  ) {
    return "NETWORK";
  }
  return "Adapter request failed";
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  shouldStop?: () => boolean
): Promise<boolean> {
  if (items.length === 0) return false;
  let nextIndex = 0;
  let stopped = false;
  const poolSize = Math.max(1, Math.min(concurrency, items.length));
  const runWorker = async () => {
    while (nextIndex < items.length) {
      if (shouldStop?.()) {
        stopped = true;
        break;
      }
      const current = nextIndex++;
      await worker(items[current]!);
    }
  };
  await Promise.all(Array.from({ length: poolSize }, () => runWorker()));
  return stopped;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  for (let i = 0; i < sortedA.length; i++) {
    if (sortedA[i] !== sortedB[i]) return false;
  }
  return true;
}

function canonicalizeJson(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([kA], [kB]) => (kA < kB ? -1 : kA > kB ? 1 : 0));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`)
    .join(",")}}`;
}

type ExistingJobMatchSnapshot = {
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
  weightsUsed: unknown;
};

type DeterministicMatchUpdate = Omit<ExistingJobMatchSnapshot, "jobId"> & {
  weightsUsed: object;
};

function hasDeterministicMatchChanged(
  existing: ExistingJobMatchSnapshot,
  next: DeterministicMatchUpdate
): boolean {
  if (
    existing.overallScore !== next.overallScore ||
    existing.technicalSkillScore !== next.technicalSkillScore ||
    existing.educationScore !== next.educationScore ||
    existing.experienceScore !== next.experienceScore ||
    existing.projectScore !== next.projectScore ||
    existing.keywordScore !== next.keywordScore
  ) {
    return true;
  }
  if (
    !areStringArraysEqual(existing.matchedSkills, next.matchedSkills) ||
    !areStringArraysEqual(existing.missingSkills, next.missingSkills) ||
    !areStringArraysEqual(existing.relevantProjects, next.relevantProjects) ||
    !areStringArraysEqual(existing.relevantExperiences, next.relevantExperiences)
  ) {
    return true;
  }
  return canonicalizeJson(existing.weightsUsed) !== canonicalizeJson(next.weightsUsed);
}

const DEFAULT_ADAPTERS: JobSourceAdapter[] = [
  remotiveAdapter,
  arbeitnowAdapter,
  remoteOkAdapter,
  himalayasAdapter,
  jobicyAdapter,
  weWorkRemotelyAdapter,
  adzunaIndiaAdapter,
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

export interface DiscoveryRunOptions {
  triggeredBy: "CRON" | "MANUAL";
  targetUserId?: string;
  adapters?: JobSourceAdapter[];
  /**
   * Optional cooperative cancellation signal for this discovery run.
   */
  signal?: AbortSignal;
  /**
   * Optional absolute epoch-ms deadline for this discovery run.
   * Production callers (cron / manual refresh) intentionally omit this until
   * deployment execution limits are verified.
   */
  deadlineAt?: number;
  /**
   * Optional relative duration budget in ms from run start. When combined with
   * deadlineAt, the earlier deadline wins.
   */
  maxDurationMs?: number;
  /**
   * Injectable clock (epoch ms) for deterministic deadline evaluation in tests.
   */
  now?: () => number;
  /**
   * Optional atomic lock configuration (defaults: 180s lease, 60s heartbeat, 10s safety margin).
   */
  lock?: DiscoveryLockConfigInput;
  /**
   * Injectable monotonic clock (ms) for deterministic lease-deadline testing.
   */
  monotonicNow?: () => number;
}

export async function runWorldwideDiscovery(
  options: DiscoveryRunOptions
): Promise<DiscoveryRunSummary> {
  // Explicit deadline and lock validation policy: reject invalid configuration
  // before touching the database or scheduling timers.
  if (options.deadlineAt !== undefined && !Number.isFinite(options.deadlineAt)) {
    throw new RangeError("deadlineAt must be a finite epoch timestamp in milliseconds");
  }
  if (
    options.maxDurationMs !== undefined &&
    (!Number.isFinite(options.maxDurationMs) || options.maxDurationMs < 0)
  ) {
    throw new RangeError(
      "maxDurationMs must be a finite non-negative duration in milliseconds"
    );
  }
  const lockConfig = resolveDiscoveryLockConfig(options.lock);

  const now = options.now ?? Date.now;
  const monotonicNow = options.monotonicNow ?? (() => performance.now());
  let deadlineAt: number | undefined;
  if (options.deadlineAt !== undefined && options.maxDurationMs !== undefined) {
    const relativeDeadline = now() + options.maxDurationMs;
    if (!Number.isFinite(relativeDeadline)) {
      throw new RangeError("maxDurationMs produced a non-finite deadline");
    }
    deadlineAt = Math.min(options.deadlineAt, relativeDeadline);
  } else if (options.deadlineAt !== undefined) {
    deadlineAt = options.deadlineAt;
  } else if (options.maxDurationMs !== undefined) {
    const relativeDeadline = now() + options.maxDurationMs;
    if (!Number.isFinite(relativeDeadline)) {
      throw new RangeError("maxDurationMs produced a non-finite deadline");
    }
    deadlineAt = relativeDeadline;
  }

  const adapters = options.adapters ?? DEFAULT_ADAPTERS;
  const lease = await acquireDiscoveryLock({
    triggeredBy: options.triggeredBy,
    sourcesQueried: adapters.length,
    config: lockConfig,
    monotonicNow,
  });
  const run = { id: lease.runId };

  const runController = new AbortController();
  let deadlineTriggered = false;
  let leaseLost = false;
  let deadlineStopped = false;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let heartbeatInFlight = false;
  let runFinished = false;
  let externalAbortHandler: (() => void) | undefined;

  const clearDeadlineTimer = () => {
    deadlineStopped = true;
    if (deadlineTimer !== undefined) {
      clearTimeout(deadlineTimer);
      deadlineTimer = undefined;
    }
  };

  const stopHeartbeat = () => {
    if (heartbeatTimer !== undefined) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
  };

  const triggerLeaseLost = () => {
    if (leaseLost) return;
    leaseLost = true;
    stopHeartbeat();
    clearDeadlineTimer();
    runController.abort();
  };

  const scheduleDeadlineTimer = () => {
    if (deadlineAt === undefined || deadlineStopped || runController.signal.aborted) {
      return;
    }
    const remainingMs = deadlineAt - now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
      deadlineTriggered = true;
      runController.abort();
      return;
    }
    // Clamp to Node's 32-bit signed setTimeout max and reschedule if more time remains
    const delayMs = Math.min(remainingMs, MAX_TIMEOUT_MS);
    deadlineTimer = setTimeout(() => {
      deadlineTimer = undefined;
      if (deadlineStopped || runController.signal.aborted) {
        return;
      }
      const leftMs = deadlineAt - now();
      if (leftMs <= 0) {
        deadlineTriggered = true;
        runController.abort();
      } else {
        scheduleDeadlineTimer();
      }
    }, delayMs);
  };

  const errors: Array<{ source: string; message: string }> = [];
  let cancellationRecorded = false;
  let finalizationAttempted = false;

  const isDeadlineExceeded = () =>
    deadlineTriggered || (deadlineAt !== undefined && now() >= deadlineAt);
  const isCancelled = () =>
    leaseLost || runController.signal.aborted || isDeadlineExceeded();

  const recordCancellation = (phase: string) => {
    if (cancellationRecorded) return;
    cancellationRecorded = true;
    const deadlineHit = isDeadlineExceeded();
    const source = leaseLost ? "LEASE_LOST" : deadlineHit ? "DEADLINE" : "CANCELLED";
    const message = leaseLost
      ? `Discovery lock lease lost during ${phase}`
      : deadlineHit
      ? `Discovery deadline exceeded during ${phase}`
      : `Discovery cancelled during ${phase}`;
    errors.push({ source, message });
    logger.warn("Discovery cooperative cancellation triggered", {
      source,
      runId: run.id,
      phase,
      reason: leaseLost
        ? "lease_lost"
        : deadlineHit
        ? "deadline_exceeded"
        : "external_abort",
    });
  };

  const renewBeforePhase = async (phase: string): Promise<boolean> => {
    if (isCancelled()) {
      recordCancellation(phase);
      return false;
    }
    try {
      await renewDiscoveryLock(lease, monotonicNow);
      if (monotonicNow() >= lease.safeLocalDeadlineMono) {
        triggerLeaseLost();
        recordCancellation(phase);
        return false;
      }
      return true;
    } catch (err) {
      if (err instanceof DiscoveryLeaseLostError) {
        triggerLeaseLost();
        recordCancellation(phase);
        return false;
      }
      logger.warn("Discovery lease phase renewal failed transiently", {
        source: "LEASE_HEARTBEAT",
        runId: run.id,
        phase,
        errorType: getSafeErrorType(err),
        reason: "Transient database error during lease renewal",
      });
      if (monotonicNow() >= lease.safeLocalDeadlineMono) {
        triggerLeaseLost();
        recordCancellation(phase);
        return false;
      }
      return true;
    }
  };

  try {
    if (options.signal) {
      if (options.signal.aborted) {
        clearDeadlineTimer();
        runController.abort();
      } else {
        externalAbortHandler = () => {
          clearDeadlineTimer();
          runController.abort();
        };
        options.signal.addEventListener("abort", externalAbortHandler, { once: true });
      }
    }

    scheduleDeadlineTimer();

    // Periodic background lease renewal; fails closed on explicit ownership loss
    // or if transient failures exceed the conservative local monotonic deadline.
    // Note: runFinished only suppresses post-exit callbacks/warnings; it does not
    // cancel an already-running heartbeat promise.
    heartbeatTimer = setInterval(() => {
      if (runFinished || heartbeatInFlight || isCancelled()) {
        return;
      }
      heartbeatInFlight = true;
      void renewDiscoveryLock(lease, monotonicNow)
        .then(() => {
          if (runFinished) return;
          if (monotonicNow() >= lease.safeLocalDeadlineMono) {
            triggerLeaseLost();
          }
        })
        .catch((err) => {
          if (runFinished) return;
          if (err instanceof DiscoveryLeaseLostError) {
            triggerLeaseLost();
            return;
          }
          logger.warn("Discovery heartbeat renewal failed transiently", {
            source: "LEASE_HEARTBEAT",
            runId: run.id,
            errorType: getSafeErrorType(err),
            reason: "Transient database error during heartbeat renewal",
          });
          if (monotonicNow() >= lease.safeLocalDeadlineMono) {
            triggerLeaseLost();
          }
        })
        .finally(() => {
          heartbeatInFlight = false;
        });
    }, lockConfig.heartbeatIntervalMs);
    if (typeof heartbeatTimer.unref === "function") {
      heartbeatTimer.unref();
    }

    const sourceStatuses: Record<string, SourceStatusEntry> = {};
    const collected: NormalizedJob[] = [];
    const adapterContext: AdapterFetchContext = {
      signal: runController.signal,
      ...(deadlineAt !== undefined ? { deadlineAt } : {}),
    };

    let hasOkOrPartialSuccess = false;
    let hasCancelledBoardDiagnostic = false;

    if (isCancelled()) {
      recordCancellation("adapters");
      const msg = isDeadlineExceeded()
        ? "Discovery deadline exceeded before source request started"
        : "Discovery cancelled before source request started";
      for (const adapter of adapters) {
        sourceStatuses[adapter.name] = { status: "ERROR", count: 0, error: msg };
      }
    } else {
      const settled = await Promise.allSettled(
        adapters.map(async (adapter): Promise<AdapterResult> => {
          if (adapter.fetchJobsWithMeta) {
            return adapter.fetchJobsWithMeta(adapterContext);
          }
          const jobs = await adapter.fetchJobs();
          return { jobs, status: "OK" };
        })
      );

      settled.forEach((res, idx) => {
        const adapter = adapters[idx]!;
        if (res.status === "fulfilled") {
          const outcome = res.value;
          const safeBoardErrors = sanitizeBoardDiagnostics(outcome.boardErrors);
          const safeError = sanitizeAdapterOutcomeError(outcome.error, safeBoardErrors);
          sourceStatuses[adapter.name] = {
            status: outcome.status,
            count: outcome.jobs.length,
            ...(safeError ? { error: safeError } : {}),
            ...(safeBoardErrors?.length ? { boardErrors: safeBoardErrors } : {}),
          };
          collected.push(...outcome.jobs);
          if (outcome.status === "OK" || outcome.status === "PARTIAL") {
            hasOkOrPartialSuccess = true;
          }
          if (safeBoardErrors?.some((b) => b.kind === "CANCELLED")) {
            hasCancelledBoardDiagnostic = true;
          }
          if (outcome.status === "ERROR" || outcome.status === "PARTIAL") {
            const msg = safeError ?? "Source reported partial/error status";
            errors.push({ source: adapter.name, message: msg });
            logger.warn("Discovery adapter reported errors", {
              source: adapter.name,
              status: outcome.status,
              error: msg,
            });
          }
        } else {
          const errorType = getSafeErrorType(res.reason);
          const msg = `Adapter request failed (${errorType})`;
          sourceStatuses[adapter.name] = { status: "ERROR", count: 0, error: msg };
          errors.push({ source: adapter.name, message: msg });
          logger.warn("Discovery adapter failed", {
            source: adapter.name,
            errorType,
            reason: "Adapter execution rejected",
          });
        }
      });

      if (isCancelled() || hasCancelledBoardDiagnostic) {
        recordCancellation("adapters");
      }
    }

  const deduped = deduplicateJobs(collected);
  const runNow = new Date();
  let newJobs = 0;
  let expiredRemoved = 0;
  let matchesCreated = 0;

  if (!(await renewBeforePhase("persistence"))) {
    // Cooperative cancellation or lease loss already recorded
  } else {
  // Batch-fetch recent active public jobs (bounded to protect serverless memory) for source-specific and canonical deduplication
  // Descriptions are intentionally omitted here and loaded selectively only for qualifying cross-source candidates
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
    },
  });

  const bySourceKey = new Map<string, string>();
  const byCanonicalKey = new Map<string, string>();
  const byUrlTitleKey = new Map<string, string>();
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
    existingTitleById.set(existing.id, existing.title ?? "");
  }

  // Pre-classify deduped jobs into cross-source matches vs same-source/new upserts
  type CrossSourcePlan = {
    kind: "cross_source";
    job: NormalizedJob;
    crossSourceId: string;
    cleanIncoming: string;
    currentTitle: string;
  };
  type UpsertPlan = {
    kind: "upsert";
    job: NormalizedJob;
    sourceKey: string;
    canonicalKey: string;
    urlTitleKey: string | null;
    sameSourceId: string | undefined;
  };

  const crossSourcePlans: CrossSourcePlan[] = [];
  const upsertPlans: UpsertPlan[] = [];
  const crossSourceIdsNeedingDesc = new Set<string>();

  for (const job of deduped) {
    const sourceKey = `${job.source}:${job.sourceId}`;
    const canonicalKey = computeCanonicalJobKey(job);
    const normUrl = normalizeApplicationUrl(job.applicationUrl);
    const urlTitleKey = normUrl ? `${normUrl}::${normalizeJobTitle(job.title)}` : null;

    const sameSourceId = bySourceKey.get(sourceKey);
    const crossSourceId = !sameSourceId
      ? byCanonicalKey.get(canonicalKey) ?? (urlTitleKey ? byUrlTitleKey.get(urlTitleKey) : undefined)
      : undefined;

    if (crossSourceId) {
      const cleanIncoming = stripHtml(job.description ?? "").slice(0, 15000);
      const currentTitle = (existingTitleById.get(crossSourceId) ?? job.title).trim();
      crossSourcePlans.push({
        kind: "cross_source",
        job,
        crossSourceId,
        cleanIncoming,
        currentTitle,
      });
      if (cleanIncoming.length >= 40) {
        crossSourceIdsNeedingDesc.add(crossSourceId);
      }
    } else {
      upsertPlans.push({
        kind: "upsert",
        job,
        sourceKey,
        canonicalKey,
        urlTitleKey,
        sameSourceId,
      });
    }
  }

  // Selective description fetch ONLY for qualifying cross-source candidates
  const existingDescById = new Map<string, string>();
  let selectiveDescFetchFailed = false;
  if (crossSourceIdsNeedingDesc.size > 0 && !isCancelled()) {
    try {
      const descRows = await prisma.job.findMany({
        where: { id: { in: Array.from(crossSourceIdsNeedingDesc) } },
        select: { id: true, description: true },
      });
      for (const row of descRows) {
        existingDescById.set(row.id, row.description ?? "");
      }
    } catch (err) {
      selectiveDescFetchFailed = true;
      const errorType = getSafeErrorType(err);
      errors.push({
        source: "DESCRIPTION_LOOKUP",
        message: `Selective description lookup failed (${errorType})`,
      });
      logger.warn(
        "Selective description lookup failed; disabling description enrichment for this run",
        {
          source: "DESCRIPTION_LOOKUP",
          errorType,
          candidateCount: crossSourceIdsNeedingDesc.size,
          reason: "Database description lookup failed",
        }
      );
    }
  } else if (crossSourceIdsNeedingDesc.size > 0 && isCancelled()) {
    selectiveDescFetchFailed = true;
    recordCancellation("persistence");
  }

  // Partition cross-source plans into refresh-only IDs (one updateMany) vs merged enriching updates (at most one per crossSourceId)
  const refreshOnlyIds = new Set<string>();
  const enrichmentIds = new Set<string>();
  type EnrichUpdateOp = {
    kind: "enrich_update";
    crossSourceId: string;
    data: {
      lastVerifiedAt: Date;
      isExpired: boolean;
      description?: string;
      experienceLevel?: string;
      jobCategory?: string;
      experienceBuckets?: string[];
      salaryRange?: string;
      salaryMin?: number | null;
      salaryMax?: number | null;
      currency?: string | null;
    };
  };
  type PersistOp = EnrichUpdateOp | UpsertPlan;

  const isBetterDescription = (candidate: string, current: string): boolean => {
    if (candidate.length !== current.length) {
      return candidate.length > current.length;
    }
    return candidate < current;
  };

  const isBetterSalary = (
    candidate: { salaryRange: string; salaryMin: number | null; salaryMax: number | null },
    current: { salaryRange: string; salaryMin: number | null; salaryMax: number | null }
  ): boolean => {
    const candStructured = candidate.salaryMin !== null || candidate.salaryMax !== null;
    const currStructured = current.salaryMin !== null || current.salaryMax !== null;
    if (candStructured !== currStructured) return candStructured;
    const candValue = candidate.salaryMax ?? candidate.salaryMin ?? 0;
    const currValue = current.salaryMax ?? current.salaryMin ?? 0;
    if (candValue !== currValue) return candValue > currValue;
    return candidate.salaryRange < current.salaryRange;
  };

  const enrichOpsById = new Map<string, EnrichUpdateOp>();

  for (const plan of crossSourcePlans) {
    const canEvaluateDescription =
      !selectiveDescFetchFailed &&
      plan.cleanIncoming.length >= 40 &&
      existingDescById.has(plan.crossSourceId);

    let shouldUpgradeDesc = false;
    if (canEvaluateDescription) {
      const currentDesc = (existingDescById.get(plan.crossSourceId) ?? "").trim();
      const isCurrentEmptyOrTitleOnly =
        currentDesc.length === 0 ||
        currentDesc.toLowerCase() === plan.currentTitle.toLowerCase();
      const isCurrentIncomplete =
        currentDesc.length < 80 &&
        plan.cleanIncoming.length >= Math.max(120, currentDesc.length * 2);
      shouldUpgradeDesc = isCurrentEmptyOrTitleOnly || isCurrentIncomplete;
    }

    const hasSalary = Boolean(plan.job.salaryRange);
    if (!shouldUpgradeDesc && !hasSalary) {
      if (!enrichmentIds.has(plan.crossSourceId)) {
        refreshOnlyIds.add(plan.crossSourceId);
      }
      continue;
    }

    // Ensure no ID is processed in both bulk refresh and individual enrichment update
    refreshOnlyIds.delete(plan.crossSourceId);
    enrichmentIds.add(plan.crossSourceId);

    const existingOp = enrichOpsById.get(plan.crossSourceId);
    const mergedData: EnrichUpdateOp["data"] = existingOp
      ? { ...existingOp.data }
      : { lastVerifiedAt: runNow, isExpired: false };

    if (shouldUpgradeDesc) {
      if (
        mergedData.description === undefined ||
        isBetterDescription(plan.cleanIncoming, mergedData.description)
      ) {
        mergedData.description = plan.cleanIncoming;
        const upgradedExperience = inferExperienceLevel(plan.currentTitle, plan.cleanIncoming);
        if (upgradedExperience) {
          mergedData.experienceLevel = upgradedExperience;
        } else {
          delete mergedData.experienceLevel;
        }
        const enrichedMeta = computeJobFilterMetadata({
          title: plan.currentTitle,
          description: plan.cleanIncoming,
          location: plan.job.location,
          country: plan.job.country,
          workMode: plan.job.workMode,
          employmentType: plan.job.employmentType,
          experienceLevel: upgradedExperience ?? plan.job.experienceLevel,
        });
        mergedData.jobCategory = enrichedMeta.jobCategory;
        mergedData.experienceBuckets = enrichedMeta.experienceBuckets;
      }
    }

    if (hasSalary && plan.job.salaryRange) {
      const candidateSalary = {
        salaryRange: plan.job.salaryRange,
        salaryMin: plan.job.salaryMin,
        salaryMax: plan.job.salaryMax,
      };
      const currentSalary = mergedData.salaryRange
        ? {
            salaryRange: mergedData.salaryRange,
            salaryMin: mergedData.salaryMin ?? null,
            salaryMax: mergedData.salaryMax ?? null,
          }
        : null;
      if (!currentSalary || isBetterSalary(candidateSalary, currentSalary)) {
        mergedData.salaryRange = plan.job.salaryRange;
        mergedData.salaryMin = plan.job.salaryMin;
        mergedData.salaryMax = plan.job.salaryMax;
        mergedData.currency = plan.job.currency;
      }
    }

    enrichOpsById.set(plan.crossSourceId, {
      kind: "enrich_update",
      crossSourceId: plan.crossSourceId,
      data: mergedData,
    });
  }

  const persistOps: PersistOp[] = [...enrichOpsById.values(), ...upsertPlans];

  // Execute single bulk updateMany for refresh-only cross-source matches (with bounded fallback)
  if (refreshOnlyIds.size > 0) {
    if (isCancelled()) {
      recordCancellation("persistence");
    } else {
      const ids = Array.from(refreshOnlyIds);
      try {
        await runFencedDbWrite(lease, (tx) =>
          tx.job.updateMany({
            where: { id: { in: ids } },
            data: {
              lastVerifiedAt: runNow,
              isExpired: false,
            },
          })
        );
      } catch (err) {
        if (err instanceof DiscoveryLeaseLostError) {
          triggerLeaseLost();
          recordCancellation("persistence");
        } else {
          const errorType = getSafeErrorType(err);
          errors.push({
            source: "REFRESH_BATCH",
            message: `Bulk refresh update failed (${errorType})`,
          });
          logger.warn(
            "Bulk refresh updateMany failed; falling back to bounded individual updates",
            {
              source: "REFRESH_BATCH",
              errorType,
              count: ids.length,
              reason: "Database bulk refresh update failed",
            }
          );
          const fallbackStopped = await runWithConcurrency(
            ids,
            PERSIST_CONCURRENCY,
            async (id) => {
              try {
                await runFencedDbWrite(lease, (tx) =>
                  tx.job.update({
                    where: { id },
                    data: {
                      lastVerifiedAt: runNow,
                      isExpired: false,
                    },
                  })
                );
              } catch (itemErr) {
                if (itemErr instanceof DiscoveryLeaseLostError) {
                  triggerLeaseLost();
                  recordCancellation("persistence");
                  return;
                }
                const errorType = getSafeErrorType(itemErr);
                errors.push({
                  source: "REFRESH_ITEM",
                  message: `Individual refresh update failed (${errorType})`,
                });
                logger.warn("Individual refresh fallback update failed", {
                  source: "REFRESH_ITEM",
                  jobId: id,
                  errorType,
                  reason: "Database refresh update failed",
                });
              }
            },
            isCancelled
          );
          if (fallbackStopped || isCancelled()) {
            recordCancellation("persistence");
          }
        }
      }
    }
  }

  // Execute remaining independent enrichment updates and same-source/new upserts with bounded concurrency
  if (isCancelled()) {
    if (persistOps.length > 0) {
      recordCancellation("persistence");
    }
  } else {
  const persistStopped = await runWithConcurrency(persistOps, PERSIST_CONCURRENCY, async (op) => {
    try {
      if (op.kind === "enrich_update") {
        await runFencedDbWrite(lease, (tx) =>
          tx.job.update({
            where: { id: op.crossSourceId },
            data: op.data,
          })
        );
        return;
      }

      const { job, sourceKey, canonicalKey, urlTitleKey, sameSourceId } = op;
      const hasIncomingDescription = (job.description ?? "").trim().length > 0;
      const filterMeta = computeJobFilterMetadata({
        title: job.title,
        description: job.description,
        location: job.location,
        country: job.country,
        workMode: job.workMode,
        employmentType: job.employmentType,
        experienceLevel: job.experienceLevel,
      });

      const persisted = await runFencedDbWrite(lease, (tx) =>
        tx.job.upsert({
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
            lastVerifiedAt: runNow,
            isExpired: false,
            remoteScope: filterMeta.remoteScope,
            jobCategory: filterMeta.jobCategory,
            isTechRole: filterMeta.isTechRole,
            indiaEligibilityTier: filterMeta.indiaEligibilityTier,
            experienceBuckets: filterMeta.experienceBuckets,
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
            lastVerifiedAt: runNow,
            remoteScope: filterMeta.remoteScope,
            jobCategory: filterMeta.jobCategory,
            isTechRole: filterMeta.isTechRole,
            indiaEligibilityTier: filterMeta.indiaEligibilityTier,
            experienceBuckets: filterMeta.experienceBuckets,
          },
        })
      );

      if (!sameSourceId) {
        newJobs++;
        if (persisted?.id) {
          bySourceKey.set(sourceKey, persisted.id);
          byCanonicalKey.set(canonicalKey, persisted.id);
          if (urlTitleKey) byUrlTitleKey.set(urlTitleKey, persisted.id);
        }
      }
    } catch (err) {
      if (err instanceof DiscoveryLeaseLostError) {
        triggerLeaseLost();
        recordCancellation("persistence");
        return;
      }
      const errorType = getSafeErrorType(err);
      const source = op.kind === "enrich_update" ? "ENRICH_UPDATE" : "JOB_UPSERT";
      const ref =
        op.kind === "enrich_update"
          ? op.crossSourceId
          : `${op.job.source}:${op.job.sourceId}`;
      errors.push({
        source,
        message: `${ref}: Database persistence failed (${errorType})`,
      });
      logger.warn("Discovery job persistence failed", {
        source,
        ref,
        errorType,
        reason: "Database persistence failed",
      });
    }
  }, isCancelled);
  if (persistStopped || isCancelled()) {
    recordCancellation("persistence");
  }
  }

  // Mark expired or stale (>30 days unverified) public jobs; never expire jobs from failed, partial, or unconfigured sources
  if (await renewBeforePhase("expiry")) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const protectedSources = Object.entries(sourceStatuses)
      .filter(
        ([, st]) =>
          st.status === "ERROR" || st.status === "PARTIAL" || st.status === "UNCONFIGURED"
      )
      .map(([name]) => name);
    try {
      const expiredRes = await runFencedDbWrite(lease, (tx) =>
        tx.job.updateMany({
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
        })
      );
      expiredRemoved = expiredRes.count;
    } catch (err) {
      if (err instanceof DiscoveryLeaseLostError) {
        triggerLeaseLost();
        recordCancellation("expiry");
      } else {
        throw err;
      }
    }
  }

  // Match recent active public jobs against enabled users using keyset-paginated minimal projections
  if (await renewBeforePhase("matching")) {
  const baseProfileWhere = options.targetUserId
    ? { userId: options.targetUserId }
    : {
        OR: [
          { preferences: { is: { discoveryEnabled: true } } },
          { preferences: { is: null } },
        ],
      };

  const fetchProfileBatch = (lastProfileId: string | null) => {
    if (options.targetUserId) {
      return prisma.profile.findMany({
        where: baseProfileWhere,
        take: 1,
        select: PROFILE_MATCH_SELECT,
      });
    }
    return prisma.profile.findMany({
      where: {
        ...baseProfileWhere,
        ...(lastProfileId ? { id: { gt: lastProfileId } } : {}),
      },
      orderBy: { id: "asc" },
      take: PROFILE_BATCH_SIZE,
      select: PROFILE_MATCH_SELECT,
    });
  };

  let lastProfileId: string | null = null;
  let batch = await fetchProfileBatch(null);

  if (batch.length > 0 && !isCancelled()) {
    const recentPublicJobs = await prisma.job.findMany({
      where: { isPublic: true, isExpired: false },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: JOB_MATCH_SELECT,
    });

    if (isCancelled()) {
      recordCancellation("matching");
    } else {
    // Prepare immutable job matching fields once per discovery run
    const preparedJobs = recentPublicJobs.map((job) => ({
      id: job.id,
      target: prepareJobMatchTarget({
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
      }),
    }));

    let matchingCancelled = false;
    while (batch.length > 0 && !matchingCancelled) {
      for (const profile of batch) {
        if (isCancelled()) {
          recordCancellation("matching");
          matchingCancelled = true;
          break;
        }
        let matchingSucceeded = false;

        try {
          // Prepare immutable candidate corpus once per profile
          const preparedCandidate = prepareCandidateMatchProfile({
            summary: profile.summary,
            skills: profile.skills,
            educations: profile.educations,
            experiences: profile.experiences,
            projects: profile.projects,
            preferences: profile.preferences,
          });

          const computedMatches = preparedJobs
            .filter(
              (job) =>
                job.target.companyLower === null ||
                !preparedCandidate.excludedCompaniesLower.has(job.target.companyLower)
            )
            .map((job) => {
              const breakdown = calculatePreparedJobMatch(preparedCandidate, job.target);

              const updateData: DeterministicMatchUpdate = {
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
                weightsUsed: breakdown.weightsUsed as object,
              };

              return {
                jobId: job.id,
                updateData,
                createData: {
                  userId: profile.userId,
                  jobId: job.id,
                  ...updateData,
                  gaps: breakdown.gaps,
                  learningAreas: breakdown.learningAreas,
                  explanation: breakdown.explanation,
                },
              };
            });

          const userProcessedCount = await withUserDbFenced(
            profile.userId,
            async (tx) => {
              await assertLockOwnership(tx, {
                lockKey: lease.lockKey,
                ownerToken: lease.ownerToken,
                runId: lease.runId,
                mode: "FOR SHARE",
              });
            },
            async (tx) => {
              if (computedMatches.length > 0) {
                const candidateJobIds = computedMatches.map((m) => m.jobId);
                const existingMatches = await tx.jobMatch.findMany({
                  where: {
                    userId: profile.userId,
                    jobId: { in: candidateJobIds },
                  },
                  select: {
                    jobId: true,
                    overallScore: true,
                    technicalSkillScore: true,
                    educationScore: true,
                    experienceScore: true,
                    projectScore: true,
                    keywordScore: true,
                    matchedSkills: true,
                    missingSkills: true,
                    relevantProjects: true,
                    relevantExperiences: true,
                    weightsUsed: true,
                  },
                });

                const existingByJobId = new Map<string, ExistingJobMatchSnapshot>(
                  existingMatches.map((m) => [m.jobId, m])
                );

                const toCreate: Array<(typeof computedMatches)[number]["createData"]> = [];
                const toUpdate: Array<{ jobId: string; updateData: DeterministicMatchUpdate }> = [];

                for (const candidate of computedMatches) {
                  const existing = existingByJobId.get(candidate.jobId);
                  if (!existing) {
                    toCreate.push(candidate.createData);
                  } else if (hasDeterministicMatchChanged(existing, candidate.updateData)) {
                    // Preserve existing AI-enriched or prior explanation, gaps, and learningAreas on update
                    toUpdate.push({
                      jobId: candidate.jobId,
                      updateData: candidate.updateData,
                    });
                  }
                }

                if (toCreate.length > 0) {
                  await tx.jobMatch.createMany({
                    data: toCreate,
                    skipDuplicates: true,
                  });
                }

                for (const item of toUpdate) {
                  await tx.jobMatch.update({
                    where: { userId_jobId: { userId: profile.userId, jobId: item.jobId } },
                    data: item.updateData,
                  });
                }
              }

              return computedMatches.length;
            },
            FENCED_USER_TX_OPTIONS
          );

          matchesCreated += userProcessedCount;
          matchingSucceeded = true;
        } catch (matchErr) {
          if (matchErr instanceof DiscoveryLeaseLostError) {
            triggerLeaseLost();
            recordCancellation("matching");
            matchingCancelled = true;
            break;
          }
          // Isolate per-user matching errors and report sanitized context without leaking PII or raw exception text
          const errorType = getSafeErrorType(matchErr);
          errors.push({
            source: "MATCH_USER",
            message: `Matching failed for a user (${errorType})`,
          });
          logger.warn("Per-user job matching failed", {
            source: "MATCH_USER",
            errorType,
            reason: "User matching transaction failed",
          });
        }

        // Send notification in a separate user-scoped transaction so notification failures cannot roll back committed matches
        if (matchingSucceeded && newJobs > 0) {
          if (isCancelled()) {
            recordCancellation("notification");
            matchingCancelled = true;
            break;
          }
          try {
            await withUserDbFenced(
              profile.userId,
              async (tx) => {
                await assertLockOwnership(tx, {
                  lockKey: lease.lockKey,
                  ownerToken: lease.ownerToken,
                  runId: lease.runId,
                  mode: "FOR SHARE",
                });
              },
              async (tx) => {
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
              },
              FENCED_USER_TX_OPTIONS
            );
          } catch (notifErr) {
            if (notifErr instanceof DiscoveryLeaseLostError) {
              triggerLeaseLost();
              recordCancellation("notification");
              matchingCancelled = true;
              break;
            }
            const errorType = getSafeErrorType(notifErr);
            errors.push({
              source: "MATCH_NOTIFICATION",
              message: `Notification failed for a user (${errorType})`,
            });
            logger.warn("Per-user discovery notification failed", {
              source: "MATCH_NOTIFICATION",
              errorType,
              reason: "User notification transaction failed",
            });
          }
        }
      }

      if (matchingCancelled || options.targetUserId || batch.length < PROFILE_BATCH_SIZE) {
        break;
      }

      if (!(await renewBeforePhase("matching"))) {
        break;
      }

      lastProfileId = batch[batch.length - 1]!.id;
      batch = await fetchProfileBatch(lastProfileId);
    }
    }
  } else if (isCancelled()) {
    recordCancellation("matching");
  }
  }
  }

  // Backward-compatible contract (predates Stage 7F-E3B): PARTIAL reflects any
  // discovered candidates or OK/PARTIAL adapter outcomes as well as persisted
  // progress; it does not imply database persistence completed for all jobs.
  const finalStatus =
    errors.length === 0
      ? "COMPLETED"
      : deduped.length > 0 || hasOkOrPartialSuccess || newJobs > 0 || matchesCreated > 0
      ? "PARTIAL"
      : "FAILED";

  if (leaseLost) {
    throw new DiscoveryLeaseLostError();
  }

  finalizationAttempted = true;
  await finalizeAndReleaseDiscoveryLock(lease, {
    status: finalStatus,
    jobsFound: deduped.length,
    newJobs,
    expiredRemoved,
    matchesCreated,
    sourceStatuses: sourceStatuses as object,
    errors: errors as object,
  });
  finalizationAttempted = false;

  return {
    runId: run.id,
    status: finalStatus,
    sourcesQueried: adapters.length,
    jobsFound: deduped.length,
    newJobs,
    expiredRemoved,
    matchesCreated,
    sourceStatuses,
  };
  } catch (err) {
    const errorType = getSafeErrorType(err);
    const engineError = {
      source: err instanceof DiscoveryLeaseLostError ? "LEASE_LOST" : "ENGINE",
      message: finalizationAttempted
        ? err instanceof DiscoveryLeaseLostError
          ? "Discovery lease expired or lost before finalization"
          : `Discovery finalization failed (${errorType})`
        : err instanceof DiscoveryLeaseLostError
        ? "Discovery lease expired or lost during execution"
        : `Discovery run failed unexpectedly (${errorType})`,
    };
    const combinedErrors = [...errors, engineError];

    logger.error("Discovery run failed", {
      source: err instanceof DiscoveryLeaseLostError ? "LEASE_LOST" : "ENGINE",
      runId: run.id,
      errorType,
      phase: finalizationAttempted ? "FINALIZE" : "EXECUTE",
      reason: finalizationAttempted
        ? err instanceof DiscoveryLeaseLostError
          ? "Lease expired or lost before finalizing discovery run"
          : "Failed to finalize discovery run record"
        : "Unexpected discovery execution error",
    });

    if (!finalizationAttempted && !leaseLost) {
      try {
        await finalizeAndReleaseDiscoveryLock(lease, {
          status: "FAILED",
          errors: combinedErrors as object,
        });
      } catch (finalizeErr) {
        logger.error("Failed to persist FAILED discovery run state", {
          source:
            finalizeErr instanceof DiscoveryLeaseLostError
              ? "LEASE_LOST"
              : "ENGINE_FINALIZE",
          runId: run.id,
          errorType: getSafeErrorType(finalizeErr),
          reason:
            finalizeErr instanceof DiscoveryLeaseLostError
              ? "Lease expired or lost before persisting FAILED state"
              : "Could not update discovery run status after execution failure",
        });
      }
    }

    throw err;
  } finally {
    runFinished = true;
    stopHeartbeat();
    clearDeadlineTimer();
    if (options.signal && externalAbortHandler) {
      options.signal.removeEventListener("abort", externalAbortHandler);
    }
  }
}
