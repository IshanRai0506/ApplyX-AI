import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { parseSalaryInfo } from "@/lib/jobs/normalization";
import { isSafeHttpUrl } from "@/lib/utils";
import { detectAtsPlatform } from "@/services/applications/readiness";
import { fetchJsonWithRetry } from "../http";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type AdapterFetchContext,
  type AdapterResult,
  type JobSourceAdapter,
  type NormalizedJob,
} from "../types";

interface ArbeitnowJob {
  slug: string;
  company_name: string;
  title: string;
  description: string;
  remote: boolean;
  url: string;
  tags?: string[];
  job_types?: string[];
  location: string;
  created_at: number;
}

export const arbeitnowAdapter: JobSourceAdapter = {
  name: "ARBEITNOW",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const res = await fetchJsonWithRetry<{ data?: ArbeitnowJob[] }>(
      "https://www.arbeitnow.com/api/job-board-api",
      {
        headers: { "User-Agent": "ApplyX-AI-Discovery/1.0" },
        signal: context?.signal,
        deadlineAt: context?.deadlineAt,
      }
    );
    if (!res.ok) {
      return {
        jobs: [],
        status: "ERROR",
        error: `Arbeitnow ${res.message}`,
      };
    }

    const list = (Array.isArray(res.data?.data) ? res.data.data : []).slice(0, 40);
    const jobs = list
      .filter((j) => j.slug && j.title && j.company_name && isSafeHttpUrl(j.url))
      .map((j) => {
        const cleanDesc = stripHtml(j.description || j.title);
        const skills = (j.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 20);
        const locInfo = classifyJobLocation(j.location, j.remote);
        const ats = detectAtsPlatform(j.url);
        const salary = parseSalaryInfo(null);

        return {
          title: j.title.trim(),
          company: j.company_name.trim(),
          country: locInfo.country,
          city: locInfo.city,
          location: j.location || (j.remote ? "Remote" : null),
          workMode: (j.remote ? "REMOTE" : "ONSITE") as "REMOTE" | "ONSITE",
          employmentType: inferEmploymentType(j.job_types?.join(" "), j.title),
          experienceLevel: inferExperienceLevel(j.title, cleanDesc),
          salaryRange: salary.salaryRange,
          salaryMin: salary.salaryMin,
          salaryMax: salary.salaryMax,
          currency: salary.currency,
          requiredSkills: skills,
          preferredSkills: [],
          skills,
          description: cleanDesc.slice(0, 15000),
          postedAt: j.created_at ? parseSafeDate(j.created_at * 1000) : null,
          expiresAt: null,
          applicationUrl: j.url,
          atsPlatform: ats.platform,
          source: "ARBEITNOW",
          sourceId: j.slug,
        };
      });

    return { jobs, status: "OK" };
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") {
      throw new Error(res.error ?? "Arbeitnow request failed");
    }
    return res.jobs;
  },
};
