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

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  job_type: string;
  publication_date: string;
  candidate_required_location: string;
  salary: string;
  description: string;
  tags?: string[];
}

export const remotiveAdapter: JobSourceAdapter = {
  name: "REMOTIVE",
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    const res = await fetchJsonWithRetry<{ jobs?: RemotiveJob[] }>(
      "https://remotive.com/api/remote-jobs?limit=40",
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
        error: `Remotive ${res.message}`,
      };
    }

    const list = Array.isArray(res.data?.jobs) ? res.data.jobs : [];
    const jobs = list
      .filter((j) => j.id && j.title && j.company_name && isSafeHttpUrl(j.url))
      .map((j) => {
        const cleanDesc = stripHtml(j.description || j.title);
        const skills = (j.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 20);
        const loc = j.candidate_required_location || "Worldwide (Remote)";
        const locInfo = classifyJobLocation(loc, true);
        const ats = detectAtsPlatform(j.url);
        const salary = parseSalaryInfo(j.salary);

        return {
          title: j.title.trim(),
          company: j.company_name.trim(),
          country: locInfo.country,
          city: locInfo.city,
          location: loc,
          workMode: "REMOTE" as const,
          employmentType: inferEmploymentType(j.job_type, j.title),
          experienceLevel: inferExperienceLevel(j.title, cleanDesc),
          salaryRange: salary.salaryRange,
          salaryMin: salary.salaryMin,
          salaryMax: salary.salaryMax,
          currency: salary.currency,
          requiredSkills: skills,
          preferredSkills: [],
          skills,
          description: cleanDesc.slice(0, 15000),
          postedAt: parseSafeDate(j.publication_date),
          expiresAt: null,
          applicationUrl: j.url,
          atsPlatform: ats.platform,
          source: "REMOTIVE",
          sourceId: String(j.id),
        };
      });

    return { jobs, status: "OK" };
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") {
      throw new Error(res.error ?? "Remotive request failed");
    }
    return res.jobs;
  },
};
