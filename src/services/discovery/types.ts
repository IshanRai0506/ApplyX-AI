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

export type AdapterStatus = "OK" | "PARTIAL" | "UNCONFIGURED" | "ERROR";

export interface BoardDiagnostic {
  board: string;
  kind: string;
  status?: number;
  message: string;
}

export interface AdapterResult {
  jobs: NormalizedJob[];
  status: AdapterStatus;
  boardErrors?: BoardDiagnostic[];
  error?: string;
}

export interface JobSourceAdapter {
  name: string;
  fetchJobs: () => Promise<NormalizedJob[]>;
  fetchJobsWithMeta?: () => Promise<AdapterResult>;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function inferExperienceLevel(
  title: string,
  description = ""
): "INTERN" | "ENTRY" | "MID" | "SENIOR" | "LEAD" | null {
  const t = title.toLowerCase();
  const d = description.slice(0, 1200).toLowerCase();

  // 1. Explicit title-level internship / co-op
  if (/\b(intern|internship|summer\s+intern|winter\s+intern|co-?op)\b/.test(t)) {
    return "INTERN";
  }

  // 2. Explicit title-level lead / principal / staff
  if (/\b(staff|principal|lead|architect|head\s+of|director|vp)\b/.test(t)) {
    return "LEAD";
  }

  // 3. Explicit title-level senior (including SDE-2/3, SDE-II/III, Software Engineer II/III)
  if (
    /\b(senior|sr\.?|sde[-\s]?[234]\b(?!\d)|sde[-\s]?ii+\b|software\s+engineer\s+(?:ii+|iii|[234])\b(?!\d))\b/.test(
      t
    )
  ) {
    return "SENIOR";
  }

  // 4. Explicit title-level entry / fresher / graduate (preventing SDE-10 matching SDE-1)
  const isTitleEntry =
    /\b(junior|jr\.?|entry[- ]?level|new\s+grad|fresher|trainee)\b/.test(t) ||
    /\b(graduate\s+engineer\s+trainee|graduate\s+trainee|graduate\s+software\s+engineer|graduate\s+developer|\(get\))\b/.test(
      t
    ) ||
    /\b(sde[-\s]?1\b(?!\d)|sde[-\s]?i\b(?!i)|software\s+engineer\s+1\b(?!\d)|software\s+engineer\s+i\b(?!i))\b/.test(
      t
    ) ||
    /\bassociate\s+(?:software|systems?|cloud|data|qa|test|ml|ai|product)?\s*(?:engineer|developer|analyst)\b|\bassociate\s+sde\b/.test(
      t
    );

  // Conservative conflict check: if title says entry-level but JD explicitly demands 5+ years, treat as unknown
  if (isTitleEntry) {
    if (/\b([5-9]|1[0-9])\+?\s*years?\s+(?:of\s+)?experience\b/.test(d)) {
      return null;
    }
    return "ENTRY";
  }

  // 5. Explicit title-level mid
  if (/\b(mid[- ]?level|intermediate)\b/.test(t)) {
    return "MID";
  }

  // 6. Description-level experience extraction when title is neutral
  if (
    /\b(0\s*years|0\s*[-–to]+\s*1\s*years?|1\s*year\s*or\s*less|up\s*to\s*1\s*year|0\s*[-–to]+\s*2\s*years?|1\s*[-–to]+\s*2\s*years?|freshers?\s*(?:welcome|eligible|can\s+apply)|for\s+freshers?)\b/.test(
      d
    )
  ) {
    return "ENTRY";
  }

  if (/\binternship\b/.test(d) && /\b(stipend|pursuing|undergraduate|final\s+year)\b/.test(d)) {
    return "INTERN";
  }

  if (/\b([5-9]|1[0-9])\+?\s*years?\s+(?:of\s+)?experience\b/.test(d)) {
    return "SENIOR";
  }

  if (/\b([2-4])\s*[-–to]+\s*([3-5])\+?\s*years?\s+(?:of\s+)?experience\b/.test(d)) {
    return "MID";
  }

  // Unknown experience should remain null rather than assuming MID or ENTRY
  return null;
}

export function inferEmploymentType(raw: string | null | undefined, title = ""): EmploymentType {
  const text = `${raw ?? ""} ${title}`.toLowerCase();
  if (text.includes("intern")) return "INTERNSHIP";
  if (text.includes("graduate") || text.includes("new grad")) return "GRADUATE";
  if (text.includes("part-time") || text.includes("part time")) return "PART_TIME";
  if (text.includes("contract") || text.includes("freelance")) return "CONTRACT";
  return "FULL_TIME";
}
