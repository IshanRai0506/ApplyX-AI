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

interface HimalayasJob {
  guid?: string;
  title?: string;
  companyName?: string;
  description?: string;
  excerpt?: string;
  employmentType?: string;
  locationRestrictions?: string[];
  applicationLink?: string;
  pubDate?: number;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string | null;
}

interface HimalayasResponse {
  jobs?: HimalayasJob[];
}

const HIMALAYAS_API_URL = "https://himalayas.app/jobs/api?limit=50";

export const himalayasAdapter: JobSourceAdapter = {
  name: "HIMALAYAS",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    return res.jobs;
  },
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    if (isCancellationRequested(context?.signal, context?.deadlineAt)) {
      return { jobs: [], status: "ERROR", error: "CANCELLED" };
    }

    const res = await fetchJsonWithRetry<HimalayasResponse>(HIMALAYAS_API_URL, {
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
      const title = item.title?.trim();
      const company = item.companyName?.trim();
      if (!title || !company) continue;

      const restrictions = Array.isArray(item.locationRestrictions)
        ? item.locationRestrictions.map((r) => String(r).trim()).filter(Boolean)
        : [];
      const rawLocation =
        restrictions.length === 0
          ? "Remote - Worldwide"
          : `Remote (${restrictions.join(", ")})`;
      const loc = classifyJobLocation(rawLocation, true);

      const description = stripHtml(item.description || item.excerpt || "").slice(0, 8000);
      const postedAt =
        typeof item.pubDate === "number" && Number.isFinite(item.pubDate)
          ? parseSafeDate(item.pubDate * 1000)
          : null;
      const appUrl = item.applicationLink && isSafeHttpUrl(item.applicationLink)
        ? item.applicationLink
        : null;
      const sourceId = (item.guid || appUrl || `${company}:${title}`).slice(0, 200);

      const salaryMin =
        typeof item.minSalary === "number" && Number.isFinite(item.minSalary)
          ? Math.round(item.minSalary)
          : null;
      const salaryMax =
        typeof item.maxSalary === "number" && Number.isFinite(item.maxSalary)
          ? Math.round(item.maxSalary)
          : null;
      const currency = item.currency?.trim() || (salaryMin || salaryMax ? "USD" : null);
      const salaryRange =
        salaryMin && salaryMax
          ? `${currency ?? "USD"} ${salaryMin.toLocaleString()}-${salaryMax.toLocaleString()}`
          : salaryMin
          ? `${currency ?? "USD"} ${salaryMin.toLocaleString()}+`
          : null;

      jobs.push({
        title,
        company,
        country: loc.country,
        city: loc.city,
        location: rawLocation,
        workMode: "REMOTE",
        employmentType: inferEmploymentType(item.employmentType, title),
        experienceLevel: inferExperienceLevel(title, description),
        salaryRange,
        salaryMin,
        salaryMax,
        currency,
        requiredSkills: [],
        preferredSkills: [],
        skills: [],
        description,
        postedAt,
        expiresAt: null,
        applicationUrl: appUrl,
        atsPlatform: "EXTERNAL",
        source: "HIMALAYAS",
        sourceId,
      });
    }

    return { jobs, status: "OK" };
  },
};
