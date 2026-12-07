import { isSafeHttpUrl } from "@/lib/utils";
import { detectAtsPlatform } from "@/services/applications/readiness";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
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
  async fetchJobs(): Promise<NormalizedJob[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch("https://remotive.com/api/remote-jobs?limit=40", {
        signal: controller.signal,
        headers: { "User-Agent": "ApplyX-AI-Discovery/1.0" },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Remotive HTTP ${res.status}`);
      }
      const data = (await res.json()) as { jobs?: RemotiveJob[] };
      const list = data.jobs ?? [];

      return list
        .filter((j) => j.id && j.title && j.company_name && isSafeHttpUrl(j.url))
        .map((j) => {
          const cleanDesc = stripHtml(j.description || j.title);
          const skills = (j.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 20);
          const loc = j.candidate_required_location || "Worldwide (Remote)";
          const ats = detectAtsPlatform(j.url);

          return {
            title: j.title.trim(),
            company: j.company_name.trim(),
            country: loc.toLowerCase().includes("worldwide") || loc.toLowerCase().includes("anywhere")
              ? "Worldwide"
              : loc.split(",")[0]?.trim() || null,
            city: null,
            location: loc,
            workMode: "REMOTE",
            employmentType: inferEmploymentType(j.job_type, j.title),
            experienceLevel: inferExperienceLevel(j.title, cleanDesc),
            salaryRange: j.salary?.trim() || null,
            salaryMin: null,
            salaryMax: null,
            currency: "USD",
            requiredSkills: skills,
            preferredSkills: [],
            skills,
            description: cleanDesc.slice(0, 15000),
            postedAt: j.publication_date ? new Date(j.publication_date) : new Date(),
            expiresAt: null,
            applicationUrl: j.url,
            atsPlatform: ats.platform,
            source: "REMOTIVE",
            sourceId: String(j.id),
          };
        });
    } finally {
      clearTimeout(timer);
    }
  },
};
