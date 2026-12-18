import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { parseSalaryInfo } from "@/lib/jobs/normalization";
import { isSafeHttpUrl } from "@/lib/utils";
import { detectAtsPlatform } from "@/services/applications/readiness";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type JobSourceAdapter,
  type NormalizedJob,
} from "../types";

interface RemoteOkItem {
  id?: string;
  position?: string;
  company?: string;
  location?: string;
  tags?: string[];
  description?: string;
  date?: string;
  apply_url?: string;
  url?: string;
  salary_min?: number;
  salary_max?: number;
}

export const remoteOkAdapter: JobSourceAdapter = {
  name: "REMOTEOK",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch("https://remoteok.com/api", {
        signal: controller.signal,
        headers: { "User-Agent": "ApplyX-AI-Discovery/1.0" },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`RemoteOK HTTP ${res.status}`);
      }
      const raw = (await res.json()) as RemoteOkItem[];
      const items = Array.isArray(raw) ? raw.filter((item) => item.id && item.position && item.company).slice(0, 40) : [];

      return items
        .map((j): NormalizedJob | null => {
          const appUrl = isSafeHttpUrl(j.apply_url)
            ? j.apply_url!
            : isSafeHttpUrl(j.url)
            ? j.url!
            : null;
          if (!appUrl) return null;

          const cleanDesc = stripHtml(j.description || j.position || "");
          const skills = (j.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 20);
          const ats = detectAtsPlatform(appUrl);
          const sMin = typeof j.salary_min === "number" && j.salary_min > 0 ? j.salary_min : null;
          const sMax = typeof j.salary_max === "number" && j.salary_max > 0 ? j.salary_max : null;
          const salary = parseSalaryInfo(null, {
            min: sMin,
            max: sMax,
            currency: sMin || sMax ? "USD" : null,
          });
          const locInfo = classifyJobLocation(j.location || "Worldwide (Remote)", true);

          return {
            title: j.position!.trim(),
            company: j.company!.trim(),
            country: locInfo.country,
            city: locInfo.city,
            location: j.location?.trim() || "Worldwide (Remote)",
            workMode: "REMOTE",
            employmentType: inferEmploymentType(undefined, j.position),
            experienceLevel: inferExperienceLevel(j.position!, cleanDesc),
            salaryRange: salary.salaryRange,
            salaryMin: salary.salaryMin,
            salaryMax: salary.salaryMax,
            currency: salary.currency,
            requiredSkills: skills,
            preferredSkills: [],
            skills,
            description: cleanDesc.slice(0, 15000),
            postedAt: parseSafeDate(j.date),
            expiresAt: null,
            applicationUrl: appUrl,
            atsPlatform: ats.platform,
            source: "REMOTEOK",
            sourceId: String(j.id),
          };
        })
        .filter((x): x is NormalizedJob => x !== null);
    } finally {
      clearTimeout(timer);
    }
  },
};
