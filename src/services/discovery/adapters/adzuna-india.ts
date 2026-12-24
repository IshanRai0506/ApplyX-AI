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

interface AdzunaResult {
  id?: string | number;
  title?: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  salary_min?: number;
  salary_max?: number;
  contract_type?: string;
  contract_time?: string;
}

interface AdzunaResponse {
  results?: AdzunaResult[];
}

/**
 * Official Adzuna India API adapter (requires ADZUNA_APP_ID & ADZUNA_APP_KEY).
 * Gracefully returns UNCONFIGURED when credentials are absent — never scrapes or fabricates data.
 */
export const adzunaIndiaAdapter: JobSourceAdapter = {
  name: "ADZUNA_INDIA",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    return res.jobs;
  },
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const appId = process.env.ADZUNA_APP_ID?.trim();
    const appKey = process.env.ADZUNA_APP_KEY?.trim();
    if (!appId || !appKey) {
      return { jobs: [], status: "UNCONFIGURED" };
    }

    if (isCancellationRequested(context?.signal, context?.deadlineAt)) {
      return { jobs: [], status: "ERROR", error: "CANCELLED" };
    }

    const url = new URL("https://api.adzuna.com/v1/api/jobs/in/search/1");
    url.searchParams.set("app_id", appId);
    url.searchParams.set("app_key", appKey);
    url.searchParams.set("results_per_page", "50");
    url.searchParams.set("what", "software engineer intern fresher developer");
    url.searchParams.set("content-type", "application/json");

    const res = await fetchJsonWithRetry<AdzunaResponse>(url.toString(), {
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

    const rawJobs = Array.isArray(res.data?.results) ? res.data.results : null;
    if (!rawJobs) {
      return { jobs: [], status: "ERROR", error: "INVALID_JSON" };
    }

    const jobs: NormalizedJob[] = [];
    for (const item of rawJobs) {
      const title = stripHtml(item.title ?? "").trim();
      const company = item.company?.display_name?.trim();
      if (!title || !company) continue;

      const rawLocation = item.location?.display_name?.trim() || "India";
      const isRemoteHint = /\bremote\b/i.test(`${title} ${rawLocation}`);
      const loc = classifyJobLocation(rawLocation, isRemoteHint);
      const description = stripHtml(item.description ?? "").slice(0, 8000);
      const appUrl = item.redirect_url && isSafeHttpUrl(item.redirect_url) ? item.redirect_url : null;
      const salaryMin =
        typeof item.salary_min === "number" && Number.isFinite(item.salary_min)
          ? Math.round(item.salary_min)
          : null;
      const salaryMax =
        typeof item.salary_max === "number" && Number.isFinite(item.salary_max)
          ? Math.round(item.salary_max)
          : null;
      const salaryRange =
        salaryMin && salaryMax
          ? `INR ${salaryMin.toLocaleString()}-${salaryMax.toLocaleString()}`
          : null;

      jobs.push({
        title,
        company,
        country: loc.country ?? "India",
        city: loc.city,
        location: rawLocation,
        workMode: isRemoteHint ? "REMOTE" : null,
        employmentType: inferEmploymentType(`${item.contract_type ?? ""} ${item.contract_time ?? ""}`, title),
        experienceLevel: inferExperienceLevel(title, description),
        salaryRange,
        salaryMin,
        salaryMax,
        currency: salaryMin || salaryMax ? "INR" : null,
        requiredSkills: [],
        preferredSkills: [],
        skills: [],
        description,
        postedAt: parseSafeDate(item.created),
        expiresAt: null,
        applicationUrl: appUrl,
        atsPlatform: "EXTERNAL",
        source: "ADZUNA_INDIA",
        sourceId: item.id !== undefined ? String(item.id) : `${company}:${title}`.slice(0, 200),
      });
    }

    return { jobs, status: "OK" };
  },
};
