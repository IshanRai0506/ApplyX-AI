import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { parseSalaryInfo, type ParsedSalaryInfo } from "@/lib/jobs/normalization";
import { isSafeHttpUrl } from "@/lib/utils";
import { getConfiguredBoards } from "../boards";
import {
  fetchJsonWithRetry,
  isCancellationRequested,
  type HttpJsonResult,
} from "../http";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type AdapterFetchContext,
  type AdapterResult,
  type BoardDiagnostic,
  type JobSourceAdapter,
  type NormalizedJob,
} from "../types";

interface GreenhouseJob {
  id: number;
  title: string;
  updated_at?: string;
  absolute_url: string;
  location?: { name?: string };
  content?: string;
}

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt?: number;
  categories?: { location?: string; commitment?: string };
  descriptionPlain?: string;
  description?: string;
}

interface AshbyCompensationComponent {
  compensationType?: string;
  interval?: string;
  currencyCode?: string;
  minValue?: number | null;
  maxValue?: number | null;
}

interface AshbyCompensation {
  compensationTierSummary?: string | null;
  scrapeableCompensationSalarySummary?: string | null;
  summaryComponents?: AshbyCompensationComponent[];
}

interface AshbyJob {
  id: string;
  title: string;
  location?: string;
  isRemote?: boolean;
  employmentType?: string;
  publishedDate?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: AshbyCompensation | null;
}

interface WorkableJob {
  shortcode: string;
  title: string;
  url?: string;
  application_url?: string;
  country?: string;
  city?: string;
  telecommuting?: boolean;
  employment_type?: string;
  published_on?: string;
  description?: string;
  full_description?: string;
}

interface SmartRecruitersPosting {
  id: string;
  name: string;
  releasedDate?: string;
  ref?: string;
  summary?: string;
  description?: string;
  jobAd?: {
    sections?: {
      jobDescription?: { title?: string; text?: string };
      qualifications?: { title?: string; text?: string };
    };
  };
  location?: { city?: string; country?: string; remote?: boolean };
  typeOfEmployment?: { label?: string };
  experienceLevel?: { label?: string };
}

interface SmartRecruitersPostingDetail {
  id?: string;
  applyUrl?: string;
  postingUrl?: string;
  jobAd?: {
    sections?: {
      jobDescription?: { title?: string; text?: string };
      qualifications?: { title?: string; text?: string };
    };
  };
}

const SMARTRECRUITERS_DETAIL_CONCURRENCY = 3;
const ATS_BOARD_CONCURRENCY = 2;
const MAX_JOBS_PER_BOARD = 20;

function getJobPriorityTier(job: NormalizedJob): number {
  const isIndia =
    job.country?.toLowerCase() === "india" ||
    /\bindia\b/i.test(job.location ?? "");
  const isFresher =
    job.experienceLevel === "ENTRY" ||
    job.experienceLevel === "INTERN" ||
    job.employmentType === "INTERNSHIP" ||
    job.employmentType === "GRADUATE";
  const isWorldwideRemote =
    job.workMode === "REMOTE" &&
    job.country?.toLowerCase() === "worldwide";

  if (isIndia && isFresher) return 0;
  if (isIndia) return 1;
  if (isWorldwideRemote) return 2;
  return 3;
}

export function prioritizeAndCapJobs(
  jobs: NormalizedJob[],
  limit = MAX_JOBS_PER_BOARD
): NormalizedJob[] {
  if (jobs.length <= limit) {
    return jobs;
  }
  return [...jobs]
    .sort((a, b) => getJobPriorityTier(a) - getJobPriorityTier(b))
    .slice(0, limit);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
  options?: {
    signal?: AbortSignal;
    deadlineAt?: number;
    onSkipped?: (item: T, index: number) => R;
  }
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const isCancelled = () =>
    isCancellationRequested(options?.signal, options?.deadlineAt);

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      if (isCancelled()) {
        if (options?.onSkipped) {
          results[current] = options.onSkipped(items[current]!, current);
        }
        continue;
      }
      results[current] = await worker(items[current]!);
    }
  };

  const poolSize = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: poolSize }, () => runWorker()));
  return results;
}

export function extractAshbySalary(
  comp: AshbyCompensation | null | undefined
): ParsedSalaryInfo {
  const empty: ParsedSalaryInfo = {
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    currency: null,
  };
  if (!comp || typeof comp !== "object") return empty;

  try {
    const rawSummary =
      (typeof comp.compensationTierSummary === "string" && comp.compensationTierSummary.trim()) ||
      (typeof comp.scrapeableCompensationSalarySummary === "string" &&
        comp.scrapeableCompensationSalarySummary.trim()) ||
      null;

    const components = Array.isArray(comp.summaryComponents) ? comp.summaryComponents : [];
    const salaryComp =
      components.find(
        (c) =>
          c &&
          typeof c === "object" &&
          (c.compensationType?.toLowerCase() === "salary" ||
            typeof c.minValue === "number" ||
            typeof c.maxValue === "number")
      ) ?? null;

    const explicitCurrency =
      salaryComp && typeof salaryComp.currencyCode === "string" && salaryComp.currencyCode.trim()
        ? salaryComp.currencyCode.trim().toUpperCase()
        : null;

    const intervalText =
      salaryComp && typeof salaryComp.interval === "string" ? salaryComp.interval.trim() : "";
    const hasAnnualInterval = /\b(year|yearly|annual|annually|yr|annum)\b/i.test(intervalText);
    const hasAnnualSummary = Boolean(
      rawSummary && /\b(year|yearly|annual|annually|yr|annum|lpa|p\.a\.)\b|\/\s*yr\b/i.test(rawSummary)
    );

    if (salaryComp) {
      const minVal =
        typeof salaryComp.minValue === "number" && Number.isFinite(salaryComp.minValue) && salaryComp.minValue > 0
          ? salaryComp.minValue
          : null;
      const maxVal =
        typeof salaryComp.maxValue === "number" && Number.isFinite(salaryComp.maxValue) && salaryComp.maxValue > 0
          ? salaryComp.maxValue
          : null;

      if (hasAnnualInterval && (minVal !== null || maxVal !== null)) {
        const min = minVal ?? maxVal!;
        const max = maxVal ?? minVal!;
        if (min <= max) {
          return parseSalaryInfo(rawSummary, {
            min,
            max,
            currency: explicitCurrency,
          });
        }
      }

      // Non-annual or missing frequency: preserve range text & explicit currency, do not assume annual numeric bounds
      const fallbackText =
        rawSummary ??
        (minVal !== null && maxVal !== null && minVal <= maxVal
          ? `${minVal.toLocaleString()} - ${maxVal.toLocaleString()}${explicitCurrency ? ` ${explicitCurrency}` : ""}${intervalText ? ` / ${intervalText}` : ""}`
          : null);
      return {
        salaryRange: fallbackText,
        salaryMin: null,
        salaryMax: null,
        currency: explicitCurrency ?? (fallbackText ? parseSalaryInfo(fallbackText).currency : null),
      };
    }

    if (rawSummary) {
      const parsed = parseSalaryInfo(rawSummary);
      if (!hasAnnualSummary) {
        return {
          salaryRange: parsed.salaryRange,
          salaryMin: null,
          salaryMax: null,
          currency: parsed.currency,
        };
      }
      return parsed;
    }

    return empty;
  } catch {
    return empty;
  }
}

async function runAtsBoardAdapter<T>(
  boards: string[],
  fetchBoard: (board: string) => Promise<{
    res: HttpJsonResult<T>;
    map: (data: T) => NormalizedJob[] | Promise<NormalizedJob[]>;
  }>,
  concurrency = ATS_BOARD_CONCURRENCY,
  context?: AdapterFetchContext
): Promise<AdapterResult> {
  if (boards.length === 0) {
    return { jobs: [], status: "UNCONFIGURED" };
  }

  const targetBoards = boards.slice(0, 10);
  type BoardOutcome =
    | { ok: true; jobs: NormalizedJob[] }
    | { ok: false; error: BoardDiagnostic };

  const outcomes = await mapWithConcurrency(
    targetBoards,
    Math.max(1, concurrency),
    async (board): Promise<BoardOutcome> => {
      try {
        const { res, map } = await fetchBoard(board);
        if (!res.ok) {
          return {
            ok: false,
            error: {
              board,
              kind: res.kind,
              status: res.status,
              message: res.message,
            },
          };
        }
        const mapped = await map(res.data);
        return { ok: true, jobs: mapped };
      } catch (err) {
        return {
          ok: false,
          error: {
            board,
            kind: "UNEXPECTED",
            message: err instanceof Error ? err.message : "Board processing failed",
          },
        };
      }
    },
    {
      signal: context?.signal,
      deadlineAt: context?.deadlineAt,
      onSkipped: (board): BoardOutcome => ({
        ok: false,
        error: {
          board,
          kind: "CANCELLED",
          message: "Cancelled before board request started",
        },
      }),
    }
  );

  const jobs: NormalizedJob[] = [];
  const boardErrors: BoardDiagnostic[] = [];
  let succeededBoards = 0;

  for (const outcome of outcomes) {
    if (outcome.ok) {
      succeededBoards += 1;
      jobs.push(...outcome.jobs);
    } else {
      boardErrors.push(outcome.error);
    }
  }

  if (boardErrors.length === 0) {
    return { jobs, status: "OK" };
  }

  const summary = boardErrors
    .slice(0, 3)
    .map((b) => `${b.board}: ${b.message}`)
    .join("; ");

  return {
    jobs,
    status: succeededBoards > 0 ? "PARTIAL" : "ERROR",
    boardErrors,
    error:
      boardErrors.length > 3
        ? `${summary} (+${boardErrors.length - 3} more)`
        : summary,
  };
}

export const greenhouseAdapter: JobSourceAdapter = {
  name: "GREENHOUSE",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const boards = getConfiguredBoards("greenhouse", process.env.GREENHOUSE_BOARDS);
    return runAtsBoardAdapter<{ jobs?: GreenhouseJob[] }>(
      boards,
      async (board) => ({
        res: await fetchJsonWithRetry<{ jobs?: GreenhouseJob[] }>(
          `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`,
          { signal: context?.signal, deadlineAt: context?.deadlineAt }
        ),
      map: (data) => {
        const list = Array.isArray(data?.jobs) ? data.jobs : [];
        const out: NormalizedJob[] = [];
        for (const j of list) {
          try {
            if (!j?.id || typeof j.title !== "string" || !j.title.trim()) continue;
            if (!isSafeHttpUrl(j.absolute_url)) continue;
            const desc = stripHtml(typeof j.content === "string" && j.content.trim() ? j.content : j.title);
            const loc = typeof j.location?.name === "string" ? j.location.name.trim() || null : null;
            const locInfo = classifyJobLocation(loc, Boolean(loc?.toLowerCase().includes("remote")));
            out.push({
              title: j.title.trim(),
              company: board,
              country: locInfo.country,
              city: locInfo.city,
              location: loc,
              workMode: loc?.toLowerCase().includes("remote") ? "REMOTE" : null,
              employmentType: inferEmploymentType(undefined, j.title),
              experienceLevel: inferExperienceLevel(j.title, desc),
              salaryRange: null,
              salaryMin: null,
              salaryMax: null,
              currency: null,
              requiredSkills: [],
              preferredSkills: [],
              skills: [],
              description: desc.slice(0, 15000),
              postedAt: parseSafeDate(j.updated_at),
              expiresAt: null,
              applicationUrl: j.absolute_url,
              atsPlatform: "GREENHOUSE",
              source: "GREENHOUSE",
              sourceId: `${board}:${j.id}`,
            });
          } catch {
            // Isolate malformed individual listing
          }
        }
        return prioritizeAndCapJobs(out);
      },
      }),
      ATS_BOARD_CONCURRENCY,
      context
    );
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Greenhouse request failed");
    return res.jobs;
  },
};

export const leverAdapter: JobSourceAdapter = {
  name: "LEVER",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const boards = getConfiguredBoards("lever", process.env.LEVER_BOARDS);
    return runAtsBoardAdapter<LeverPosting[]>(
      boards,
      async (company) => ({
        res: await fetchJsonWithRetry<LeverPosting[]>(
          `https://api.lever.co/v0/postings/${company}?mode=json`,
          { signal: context?.signal, deadlineAt: context?.deadlineAt }
        ),
      map: (list) => {
        const items = Array.isArray(list) ? list : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          try {
            if (typeof j?.id !== "string" || !j.id.trim()) continue;
            if (typeof j.text !== "string" || !j.text.trim()) continue;
            if (!isSafeHttpUrl(j.hostedUrl)) continue;
            const rawDesc =
              (typeof j.descriptionPlain === "string" && j.descriptionPlain.trim()) ||
              (typeof j.description === "string" && j.description.trim()) ||
              j.text;
            const desc = stripHtml(rawDesc);
            const loc = typeof j.categories?.location === "string" ? j.categories.location.trim() || null : null;
            const locInfo = classifyJobLocation(loc, Boolean(loc?.toLowerCase().includes("remote")));
            out.push({
              title: j.text.trim(),
              company,
              country: locInfo.country,
              city: locInfo.city,
              location: loc,
              workMode: loc?.toLowerCase().includes("remote") ? "REMOTE" : null,
              employmentType: inferEmploymentType(j.categories?.commitment, j.text),
              experienceLevel: inferExperienceLevel(j.text, desc),
              salaryRange: null,
              salaryMin: null,
              salaryMax: null,
              currency: null,
              requiredSkills: [],
              preferredSkills: [],
              skills: [],
              description: desc.slice(0, 15000),
              postedAt: parseSafeDate(j.createdAt) ?? new Date(),
              expiresAt: null,
              applicationUrl: j.hostedUrl,
              atsPlatform: "LEVER",
              source: "LEVER",
              sourceId: `${company}:${j.id}`,
            });
          } catch {
            // Isolate malformed individual listing
          }
        }
        return prioritizeAndCapJobs(out);
      },
      }),
      ATS_BOARD_CONCURRENCY,
      context
    );
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Lever request failed");
    return res.jobs;
  },
};

export const ashbyAdapter: JobSourceAdapter = {
  name: "ASHBY",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const boards = getConfiguredBoards("ashby", process.env.ASHBY_BOARDS);
    return runAtsBoardAdapter<{ jobs?: AshbyJob[] }>(
      boards,
      async (board) => ({
        res: await fetchJsonWithRetry<{ jobs?: AshbyJob[] }>(
          `https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`,
          { signal: context?.signal, deadlineAt: context?.deadlineAt }
        ),
      map: (data) => {
        const items = Array.isArray(data?.jobs) ? data.jobs : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          try {
            if (typeof j?.id !== "string" || !j.id.trim()) continue;
            if (typeof j.title !== "string" || !j.title.trim()) continue;
            const url = isSafeHttpUrl(j.applyUrl)
              ? j.applyUrl!
              : isSafeHttpUrl(j.jobUrl)
              ? j.jobUrl!
              : null;
            if (!url) continue;
            const rawDesc =
              (typeof j.descriptionPlain === "string" && j.descriptionPlain.trim()) ||
              (typeof j.descriptionHtml === "string" && j.descriptionHtml.trim()) ||
              j.title;
            const desc = stripHtml(rawDesc);
            const loc = typeof j.location === "string" ? j.location.trim() || null : null;
            const locInfo = classifyJobLocation(
              loc,
              Boolean(j.isRemote || loc?.toLowerCase().includes("remote"))
            );
            const salary = extractAshbySalary(j.compensation);
            out.push({
              title: j.title.trim(),
              company: board,
              country: locInfo.country,
              city: locInfo.city,
              location: loc,
              workMode: j.isRemote || loc?.toLowerCase().includes("remote") ? "REMOTE" : null,
              employmentType: inferEmploymentType(j.employmentType, j.title),
              experienceLevel: inferExperienceLevel(j.title, desc),
              salaryRange: salary.salaryRange,
              salaryMin: salary.salaryMin,
              salaryMax: salary.salaryMax,
              currency: salary.currency,
              requiredSkills: [],
              preferredSkills: [],
              skills: [],
              description: desc.slice(0, 15000),
              postedAt: parseSafeDate(j.publishedDate) ?? new Date(),
              expiresAt: null,
              applicationUrl: url,
              atsPlatform: "ASHBY",
              source: "ASHBY",
              sourceId: `${board}:${j.id}`,
            });
          } catch {
            // Isolate malformed individual listing
          }
        }
        return prioritizeAndCapJobs(out);
      },
      }),
      ATS_BOARD_CONCURRENCY,
      context
    );
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Ashby request failed");
    return res.jobs;
  },
};

export const workableAdapter: JobSourceAdapter = {
  name: "WORKABLE",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const accounts = getConfiguredBoards("workable", process.env.WORKABLE_BOARDS);
    return runAtsBoardAdapter<{ jobs?: WorkableJob[] }>(
      accounts,
      async (account) => ({
        res: await fetchJsonWithRetry<{ jobs?: WorkableJob[] }>(
          `https://apply.workable.com/api/v1/widget/accounts/${account}?details=true`,
          { signal: context?.signal, deadlineAt: context?.deadlineAt }
        ),
      map: (data) => {
        const items = Array.isArray(data?.jobs) ? data.jobs : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          try {
            if (typeof j?.shortcode !== "string" || !j.shortcode.trim()) continue;
            if (typeof j.title !== "string" || !j.title.trim()) continue;
            const url = isSafeHttpUrl(j.application_url)
              ? j.application_url!
              : isSafeHttpUrl(j.url)
              ? j.url!
              : null;
            if (!url) continue;
            const rawDesc =
            (typeof j.full_description === "string" && j.full_description.trim()) ||
            (typeof j.description === "string" && j.description.trim()) ||
            "";
          const desc = rawDesc ? stripHtml(rawDesc) : "";
            const loc = [j.city, j.country].filter((v) => typeof v === "string" && v.trim()).join(", ") || null;
            const locInfo = classifyJobLocation(loc, Boolean(j.telecommuting));
            out.push({
              title: j.title.trim(),
              company: account,
              country: locInfo.country ?? (j.country || null),
              city: locInfo.city ?? (j.city || null),
              location: loc,
              workMode: j.telecommuting ? "REMOTE" : null,
              employmentType: inferEmploymentType(j.employment_type, j.title),
              experienceLevel: inferExperienceLevel(j.title, desc),
              salaryRange: null,
              salaryMin: null,
              salaryMax: null,
              currency: null,
              requiredSkills: [],
              preferredSkills: [],
              skills: [],
              description: desc.slice(0, 15000),
              postedAt: parseSafeDate(j.published_on) ?? new Date(),
              expiresAt: null,
              applicationUrl: url,
              atsPlatform: "WORKABLE",
              source: "WORKABLE",
              sourceId: `${account}:${j.shortcode}`,
            });
          } catch {
            // Isolate malformed individual listing
          }
        }
        return prioritizeAndCapJobs(out);
      },
      }),
      ATS_BOARD_CONCURRENCY,
      context
    );
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Workable request failed");
    return res.jobs;
  },
};

function combineSmartRecruitersSections(detail: SmartRecruitersPostingDetail | null | undefined): string | null {
  if (!detail || typeof detail !== "object") return null;
  const sections = detail.jobAd?.sections;
  if (!sections || typeof sections !== "object") return null;

  const jobDesc =
    typeof sections.jobDescription?.text === "string"
      ? stripHtml(sections.jobDescription.text)
      : "";
  const qualifications =
    typeof sections.qualifications?.text === "string"
      ? stripHtml(sections.qualifications.text)
      : "";

  if (jobDesc && qualifications && qualifications !== jobDesc && !jobDesc.includes(qualifications)) {
    return `${jobDesc}\n\n${qualifications}`;
  }
  return jobDesc || qualifications || null;
}

export const smartRecruitersAdapter: JobSourceAdapter = {
  name: "SMARTRECRUITERS",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const companies = getConfiguredBoards("smartrecruiters", process.env.SMARTRECRUITERS_BOARDS);
    const detailCancelledBoards: string[] = [];
    const result = await runAtsBoardAdapter<{ content?: SmartRecruitersPosting[] }>(
      companies,
      async (company) => ({
        res: await fetchJsonWithRetry<{ content?: SmartRecruitersPosting[] }>(
          `https://api.smartrecruiters.com/v1/companies/${company}/postings?limit=20`,
          { signal: context?.signal, deadlineAt: context?.deadlineAt }
        ),
      map: async (data) => {
        const rawItems = Array.isArray(data?.content) ? data.content.slice(0, 20) : [];
        const validItems: SmartRecruitersPosting[] = [];
        const seenIds = new Set<string>();

        for (const item of rawItems) {
          if (typeof item?.id !== "string" || !item.id.trim()) continue;
          if (typeof item.name !== "string" || !item.name.trim()) continue;
          if (seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          validItems.push(item);
        }

        let detailCancelled = false;
        const details = await mapWithConcurrency(
          validItems,
          SMARTRECRUITERS_DETAIL_CONCURRENCY,
          async (posting) => {
            try {
              const detailRes = await fetchJsonWithRetry<SmartRecruitersPostingDetail>(
                `https://api.smartrecruiters.com/v1/companies/${company}/postings/${encodeURIComponent(
                  posting.id
                )}`,
                { signal: context?.signal, deadlineAt: context?.deadlineAt }
              );
              if (!detailRes.ok) {
                if (detailRes.kind === "CANCELLED") {
                  detailCancelled = true;
                }
                return null;
              }
              return detailRes.data;
            } catch {
              return null;
            }
          },
          {
            signal: context?.signal,
            deadlineAt: context?.deadlineAt,
            onSkipped: () => {
              detailCancelled = true;
              return null;
            },
          }
        );
        if (detailCancelled) {
          detailCancelledBoards.push(company);
        }

        const out: NormalizedJob[] = [];
        for (let i = 0; i < validItems.length; i++) {
          const j = validItems[i]!;
          const detail = details[i];
          try {
            const loc =
              [j.location?.city, j.location?.country]
                .filter((v) => typeof v === "string" && v.trim())
                .join(", ") || null;
            const locInfo = classifyJobLocation(loc, Boolean(j.location?.remote));

            const defaultUrl = `https://jobs.smartrecruiters.com/${company}/${encodeURIComponent(j.id)}`;
            let applicationUrl: string | null = isSafeHttpUrl(defaultUrl) ? defaultUrl : null;
            if (detail && typeof detail === "object") {
              if (typeof detail.applyUrl === "string" && detail.applyUrl.trim()) {
                applicationUrl = isSafeHttpUrl(detail.applyUrl) ? detail.applyUrl : null;
              } else if (typeof detail.postingUrl === "string" && detail.postingUrl.trim()) {
                applicationUrl = isSafeHttpUrl(detail.postingUrl) ? detail.postingUrl : null;
              }
            }

            const enrichedDesc = combineSmartRecruitersSections(detail);
            const listingDesc =
              combineSmartRecruitersSections(j) ??
              (typeof j.summary === "string" && j.summary.trim()
                ? stripHtml(j.summary)
                : typeof j.description === "string" && j.description.trim()
                ? stripHtml(j.description)
                : "");
            const description = (enrichedDesc ?? listingDesc).slice(0, 15000);
            const experienceContext = description
              ? `${j.experienceLevel?.label ?? ""} ${description}`
              : j.experienceLevel?.label ?? "";

            out.push({
              title: j.name.trim(),
              company,
              country: locInfo.country ?? (j.location?.country || null),
              city: locInfo.city ?? (j.location?.city || null),
              location: loc,
              workMode: j.location?.remote ? "REMOTE" : null,
              employmentType: inferEmploymentType(j.typeOfEmployment?.label, j.name),
              experienceLevel: inferExperienceLevel(j.name, experienceContext),
              salaryRange: null,
              salaryMin: null,
              salaryMax: null,
              currency: null,
              requiredSkills: [],
              preferredSkills: [],
              skills: [],
              description,
              postedAt: parseSafeDate(j.releasedDate) ?? new Date(),
              expiresAt: null,
              applicationUrl,
              atsPlatform: "SMARTRECRUITERS",
              source: "SMARTRECRUITERS",
              sourceId: `${company}:${j.id}`,
            });
          } catch {
            // Isolate malformed individual listing
          }
        }
        return out;
      },
      }),
      1,
      context
    );
    if (
      detailCancelledBoards.length > 0 &&
      (result.status === "OK" || result.status === "PARTIAL")
    ) {
      const boardErrors: BoardDiagnostic[] = [
        ...(result.boardErrors ?? []),
        ...detailCancelledBoards.map((board) => ({
          board,
          kind: "CANCELLED",
          message: "Cancelled before all detail requests completed",
        })),
      ];
      const summary = boardErrors
        .slice(0, 3)
        .map((b) => `${b.board}: ${b.message}`)
        .join("; ");
      return {
        ...result,
        status: "PARTIAL",
        boardErrors,
        error:
          boardErrors.length > 3
            ? `${summary} (+${boardErrors.length - 3} more)`
            : summary,
      };
    }
    return result;
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "SmartRecruiters request failed");
    return res.jobs;
  },
};
