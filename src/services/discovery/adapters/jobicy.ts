import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { isSafeHttpUrl } from "@/lib/utils";
import { fetchJsonWithRetry, isCancellationRequested } from "../http";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type AdapterFetchContext,
  type AdapterResult,
  type JobSourceAdapter,
  type NormalizedJob,
} from "../types";

interface JobicyJob {
  id?: number | string;
  url?: string;
  jobTitle?: string;
  companyName?: string;
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  annualSalaryMin?: string | number | null;
  annualSalaryMax?: string | number | null;
  salaryCurrency?: string | null;
}

interface JobicyResponse {
  jobs?: JobicyJob[];
}

const JOBICY_API_URL = "https://jobicy.com/api/v2/remote-jobs?count=50&tag=dev";

export const jobicyAdapter: JobSourceAdapter = {
  name: "JOBICY",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    return res.jobs;
  },
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    if (isCancellationRequested(context?.signal, context?.deadlineAt)) {
      return { jobs: [], status: "ERROR", error: "CANCELLED" };
    }

    const res = await fetchJsonWithRetry<JobicyResponse>(JOBICY_API_URL, {
      timeoutMs: 8_000,
      maxRetries: 1,
      signal: context?.signal,
      deadlineAt: context?.deadlineAt,
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      return {
        jobs: [],
        status: "ERROR",
        error: res.kind === "HTTP_TRANSIENT" || res.kind === "HTTP_PERMANENT"
          ? `HTTP ${res.status ?? 0}`
          : res.kind,
      };
    }

    const rawJobs = Array.isArray(res.data?.jobs) ? res.data.jobs : null;
    if (!rawJobs) {
      return { jobs: [], status: "ERROR", error: "INVALID_JSON" };
    }

    const jobs: NormalizedJob[] = [];
    for (const item of rawJobs) {
      const title = item.jobTitle?.trim();
      const company = item.companyName?.trim();
      if (!title || !company) continue;

      const geoRaw = item.jobGeo?.trim() || "";
      const rawLocation = geoRaw ? `Remote, ${geoRaw}` : "Remote";
      const loc = classifyJobLocation(rawLocation, true);

      const description = stripHtml(item.jobDescription || item.jobExcerpt || "").slice(0, 8000);
      const employmentRaw = Array.isArray(item.jobType) ? item.jobType.join(" ") : "";
      const appUrl = item.url && isSafeHttpUrl(item.url) ? item.url : null;
      const sourceId = item.id !== undefined ? String(item.id) : `${company}:${title}`.slice(0, 200);

      const minNum = Number(item.annualSalaryMin);
      const maxNum = Number(item.annualSalaryMax);
      const salaryMin = Number.isFinite(minNum) && minNum > 0 ? Math.round(minNum) : null;
      const salaryMax = Number.isFinite(maxNum) && maxNum > 0 ? Math.round(maxNum) : null;
      const currency = item.salaryCurrency?.trim() || (salaryMin || salaryMax ? "USD" : null);
      const salaryRange =
        salaryMin && salaryMax
          ? `${currency ?? "USD"} ${salaryMin.toLocaleString()}-${salaryMax.toLocaleString()}`
          : null;

      jobs.push({
        title,
        company,
        country: loc.country,
        city: loc.city,
        location: rawLocation,
        workMode: "REMOTE",
        employmentType: inferEmploymentType(employmentRaw, title),
        experienceLevel: inferExperienceLevel(title, `${item.jobLevel ?? ""} ${description}`),
        salaryRange,
        salaryMin,
        salaryMax,
        currency,
        requiredSkills: [],
        preferredSkills: [],
        skills: [],
        description,
        postedAt: parseSafeDate(item.pubDate),
        expiresAt: null,
        applicationUrl: appUrl,
        atsPlatform: "EXTERNAL",
        source: "JOBICY",
        sourceId,
      });
    }

    return { jobs, status: "OK" };
  },
};
