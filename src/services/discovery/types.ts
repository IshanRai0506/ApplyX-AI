import type { EmploymentType, WorkMode } from "@prisma/client";

export interface NormalizedJob {
  title: string;
  company: string;
  country: string | null;
  city: string | null;
  location: string | null;
  workMode: WorkMode | null;
  employmentType: EmploymentType;
  experienceLevel: "INTERN" | "ENTRY" | "MID" | "SENIOR" | "LEAD" | null;
  salaryRange: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  skills: string[];
  description: string;
  postedAt: Date | null;
  expiresAt: Date | null;
  applicationUrl: string | null;
  atsPlatform: string | null;
  source: string;
  sourceId: string;
}

export interface JobSourceAdapter {
  name: string;
  fetchJobs: () => Promise<NormalizedJob[]>;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function inferExperienceLevel(
  title: string,
  description = ""
): "INTERN" | "ENTRY" | "MID" | "SENIOR" | "LEAD" | null {
  const text = `${title} ${description.slice(0, 400)}`.toLowerCase();
  if (/\bintern\b|\binternship\b/.test(text)) return "INTERN";
  if (/\bjunior\b|\bentry\b|\bgraduate\b|\bfresher\b|\bnew grad\b/.test(text)) return "ENTRY";
  if (/\bstaff\b|\bprincipal\b|\blead\b|\barchitect\b/.test(text)) return "LEAD";
  if (/\bsenior\b|\bsr\.\b/.test(text)) return "SENIOR";
  return "MID";
}

export function inferEmploymentType(raw: string | null | undefined, title = ""): EmploymentType {
  const text = `${raw ?? ""} ${title}`.toLowerCase();
  if (text.includes("intern")) return "INTERNSHIP";
  if (text.includes("graduate") || text.includes("new grad")) return "GRADUATE";
  if (text.includes("part-time") || text.includes("part time")) return "PART_TIME";
  if (text.includes("contract") || text.includes("freelance")) return "CONTRACT";
  return "FULL_TIME";
}
