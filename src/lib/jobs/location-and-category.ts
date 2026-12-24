export const INDIA_CITIES = [
  "Bengaluru",
  "Hyderabad",
  "Pune",
  "Mumbai",
  "Delhi NCR",
  "Chennai",
  "Noida",
  "Gurugram",
  "Kolkata",
  "Indore",
  "Bhopal",
] as const;

export const SUPPORTED_COUNTRIES = [
  "India",
  "USA",
  "UK",
  "Canada",
  "Germany",
  "Netherlands",
  "Singapore",
  "Australia",
  "UAE",
  "Worldwide",
  "Other",
] as const;

export const JOB_CATEGORIES = [
  { id: "SOFTWARE_ENGINEERING", label: "Software Engineering" },
  { id: "BACKEND", label: "Backend Development" },
  { id: "FRONTEND", label: "Frontend Development" },
  { id: "FULL_STACK", label: "Full Stack Development" },
  { id: "AI_ML", label: "AI & Machine Learning" },
  { id: "DATA_SCIENCE", label: "Data Science" },
  { id: "DATA_ENGINEERING", label: "Data Engineering" },
  { id: "CYBERSECURITY", label: "Cybersecurity" },
  { id: "CLOUD_DEVOPS", label: "Cloud & DevOps" },
  { id: "MOBILE", label: "Mobile Development" },
  { id: "PRODUCT_MANAGEMENT", label: "Product Management" },
  { id: "UI_UX", label: "UI/UX Design" },
  { id: "BUSINESS_ANALYTICS", label: "Business Analytics" },
  { id: "QA_TESTING", label: "QA & Testing" },
  { id: "INTERNSHIPS", label: "Internships" },
  { id: "GRADUATE", label: "Graduate Programs" },
] as const;

export type JobCategoryId = (typeof JOB_CATEGORIES)[number]["id"];

export type RemoteScope =
  | "WORLDWIDE"
  | "INDIA_REMOTE"
  | "COUNTRY_RESTRICTED"
  | "REMOTE_UNKNOWN"
  | "ONSITE_OR_HYBRID";

export type ExperienceBucket =
  | "INTERNSHIP"
  | "FRESHER"
  | "0_1"
  | "1_2"
  | "2_3"
  | "3_5"
  | "5_PLUS";

const CITY_ALIASES: Array<[RegExp, string]> = [
  [/\b(bengaluru|bangalore)\b/i, "Bengaluru"],
  [/\bhyderabad\b/i, "Hyderabad"],
  [/\bpune\b/i, "Pune"],
  [/\bmumbai\b/i, "Mumbai"],
  [/\b(delhi\s*ncr|new\s*delhi|delhi)\b/i, "Delhi NCR"],
  [/\bchennai\b/i, "Chennai"],
  [/\bnoida\b/i, "Noida"],
  [/\b(gurugram|gurgaon)\b/i, "Gurugram"],
  [/\bkolkata\b/i, "Kolkata"],
  [/\bindore\b/i, "Indore"],
  [/\bbhopal\b/i, "Bhopal"],
];

const COUNTRY_ALIASES: Array<[RegExp, string]> = [
  [/\bindia\b/i, "India"],
  [/\b(usa|u\.s\.a\.|united states|us only|north america)\b/i, "USA"],
  [/\b(uk|u\.k\.|united kingdom|england|london)\b/i, "UK"],
  [/\bcanada\b/i, "Canada"],
  [/\bgermany\b|\bberlin\b|\bmunich\b/i, "Germany"],
  [/\bnetherlands\b|\bamsterdam\b/i, "Netherlands"],
  [/\bsingapore\b/i, "Singapore"],
  [/\baustralia\b|\bsydney\b|\bmelbourne\b/i, "Australia"],
  [/\b(uae|united arab emirates|dubai|abu dhabi)\b/i, "UAE"],
];

const REGION_ALIASES: Array<[RegExp, string]> = [
  [/\b(emea|europe|eu\s*only|european\s*union)\b/i, "EMEA"],
  [/\b(apac|asia[- ]?pacific)\b/i, "APAC"],
  [/\b(latam|latin\s*america)\b/i, "LATAM"],
  [/\b(north\s*america|us\/canada|usa\/canada|americas)\b/i, "North America"],
];

export function parseSafeDate(raw: string | number | Date | null | undefined): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function classifyJobLocation(
  rawLocation: string | null | undefined,
  isRemoteHint = false
): {
  country: string | null;
  city: string | null;
  remoteScope: RemoteScope;
} {
  const text = (rawLocation ?? "").trim();
  const lower = text.toLowerCase();
  const isRemote = isRemoteHint || /\bremote\b|\banywhere\b|\bdistributed\b/i.test(text);

  let city: string | null = null;
  for (const [pattern, canonical] of CITY_ALIASES) {
    if (pattern.test(text)) {
      city = canonical;
      break;
    }
  }

  let country: string | null = city || /\bindia\b/i.test(text) ? "India" : null;
  let region: string | null = null;

  if (!country) {
    for (const [pattern, canonical] of REGION_ALIASES) {
      if (pattern.test(text)) {
        region = canonical;
        break;
      }
    }
  }

  if (!country && !region) {
    for (const [pattern, canonical] of COUNTRY_ALIASES) {
      if (pattern.test(text)) {
        country = canonical;
        break;
      }
    }
  }

  const isExplicitWorldwide =
    /\b(worldwide|global|anywhere|remote\s*[-–—]?\s*anywhere|international)\b/i.test(lower) &&
    !country &&
    !region;

  if (isExplicitWorldwide) {
    return {
      country: "Worldwide",
      city: null,
      remoteScope: "WORLDWIDE",
    };
  }

  if (isRemote && country === "India") {
    return { country: "India", city, remoteScope: "INDIA_REMOTE" };
  }

  if (isRemote && (country || region)) {
    return { country: country ?? region, city, remoteScope: "COUNTRY_RESTRICTED" };
  }

  if (isRemote && !country && !region) {
    // Ambiguous "Remote" without country/region/worldwide qualifier -> mark REMOTE_UNKNOWN honestly
    return {
      country: null,
      city: null,
      remoteScope: "REMOTE_UNKNOWN",
    };
  }

  return {
    country: country ?? region ?? (text.split(",").pop()?.trim() || null),
    city: city ?? (text.split(",")[0]?.trim() || null),
    remoteScope: "ONSITE_OR_HYBRID",
  };
}

export function inferJobCategory(
  title: string,
  description = "",
  employmentType = "FULL_TIME"
): JobCategoryId {
  const t = title.toLowerCase();
  const d = `${title} ${description.slice(0, 600)}`.toLowerCase();

  if (employmentType === "INTERNSHIP" || /\bintern\b|\binternship\b/.test(t)) return "INTERNSHIPS";
  if (employmentType === "GRADUATE" || /\bgraduate\b|\bnew grad\b|\bfresher\b/.test(t)) return "GRADUATE";
  if (/\b(ai|ml|machine learning|deep learning|llm|nlp|computer vision)\b/.test(t)) return "AI_ML";
  if (/\bdata scientist\b|\bdata science\b/.test(t)) return "DATA_SCIENCE";
  if (/\bdata engineer\b|\betl\b|\bspark\b|\bdatabricks\b/.test(t)) return "DATA_ENGINEERING";
  if (/\b(security|cybersecurity|infosec|appsec|soc analyst)\b/.test(t)) return "CYBERSECURITY";
  if (/\b(devops|sre|site reliability|cloud engineer|kubernetes|platform engineer)\b/.test(t)) return "CLOUD_DEVOPS";
  if (/\b(ios|android|react native|flutter|mobile)\b/.test(t)) return "MOBILE";
  if (/\b(frontend|front-end|ui developer|react developer)\b/.test(t)) return "FRONTEND";
  if (/\b(backend|back-end|api engineer|server engineer)\b/.test(t)) return "BACKEND";
  if (/\b(full[- ]?stack)\b/.test(t)) return "FULL_STACK";
  if (/\b(product manager|product lead|apm)\b/.test(t)) return "PRODUCT_MANAGEMENT";
  if (/\b(ui\/ux|ux designer|product designer|ui designer)\b/.test(t)) return "UI_UX";
  if (/\b(business analyst|data analyst|analytics)\b/.test(t)) return "BUSINESS_ANALYTICS";
  if (/\b(qa|quality assurance|sdet|test engineer|automation test)\b/.test(t)) return "QA_TESTING";
  if (/\b(software|developer|engineer|programmer)\b/.test(d)) return "SOFTWARE_ENGINEERING";
  return "SOFTWARE_ENGINEERING";
}

export function isUnrelatedNonTechRole(title: string): boolean {
  const t = title.toLowerCase();
  const nonTech =
    /\b(account executive|sales representative|business development|bdr|sdr|recruiter|talent acquisition|hr generalist|telecaller|customer support|cold call|digital marketing|seo specialist)\b/.test(
      t
    );
  const hasTech =
    /\b(engineer|developer|software|data|devops|cloud|security|qa|sdet|product manager|designer|analyst|intern)\b/.test(
      t
    );
  return nonTech && !hasTech;
}

export const ALL_EXPERIENCE_BUCKETS: readonly ExperienceBucket[] = [
  "INTERNSHIP",
  "FRESHER",
  "0_1",
  "1_2",
  "2_3",
  "3_5",
  "5_PLUS",
] as const;

export interface JobFilterMetadata {
  remoteScope: RemoteScope;
  jobCategory: JobCategoryId;
  isTechRole: boolean;
  indiaEligibilityTier: number;
  experienceBuckets: ExperienceBucket[];
}

/**
 * Deterministically computes indexed discovery filter columns for a Job row.
 * Shared across migration backfill, discovery ingestion, and manual job creation
 * so PostgreSQL queries match the historical in-memory filter semantics identically.
 */
export function computeJobFilterMetadata(job: {
  title: string;
  description?: string | null;
  location?: string | null;
  country?: string | null;
  workMode?: string | null;
  employmentType?: string | null;
  experienceLevel?: string | null;
}): JobFilterMetadata {
  const description = job.description ?? "";
  const employmentType = job.employmentType ?? "FULL_TIME";
  const locInfo = classifyJobLocation(
    job.location || job.country,
    job.workMode === "REMOTE"
  );
  const indiaEligibilityTier =
    locInfo.remoteScope === "ONSITE_OR_HYBRID" && locInfo.country === "India"
      ? 0
      : locInfo.remoteScope === "INDIA_REMOTE"
      ? 1
      : locInfo.remoteScope === "WORLDWIDE"
      ? 2
      : locInfo.remoteScope === "REMOTE_UNKNOWN"
      ? 3
      : 4;

  const jobCategory = inferJobCategory(job.title, description, employmentType);
  const isTechRole = !isUnrelatedNonTechRole(job.title);
  const experienceBuckets = ALL_EXPERIENCE_BUCKETS.filter((bucket) =>
    matchesExperienceBucket(
      {
        experienceLevel: job.experienceLevel ?? null,
        employmentType,
        title: job.title,
        description,
      },
      bucket
    )
  );

  return {
    remoteScope: locInfo.remoteScope,
    jobCategory,
    isTechRole,
    indiaEligibilityTier,
    experienceBuckets,
  };
}

export function matchesExperienceBucket(
  job: { experienceLevel: string | null; employmentType: string; title: string; description: string },
  bucket: ExperienceBucket
): boolean {
  const titleText = job.title.toLowerCase();
  const text = `${job.title} ${job.description.slice(0, 800)}`.toLowerCase();
  const isSeniorOrLead = job.experienceLevel === "SENIOR" || job.experienceLevel === "LEAD";
  const isMidOrAbove = isSeniorOrLead || job.experienceLevel === "MID";

  switch (bucket) {
    case "INTERNSHIP":
      return (
        job.experienceLevel === "INTERN" ||
        job.employmentType === "INTERNSHIP" ||
        /\bintern(?:ship)?\b|\bco-?op\b/.test(titleText)
      );
    case "FRESHER":
      if (isMidOrAbove) return false;
      return (
        job.experienceLevel === "ENTRY" ||
        job.experienceLevel === "INTERN" ||
        job.employmentType === "INTERNSHIP" ||
        job.employmentType === "GRADUATE" ||
        /\b(fresher|new\s+grad|graduate\s+engineer\s+trainee|graduate\s+trainee|\(get\)|entry[- ]?level|0\s*years|0\s*[-–to]+\s*1\s*year|1\s*year\s*or\s*less)\b/.test(
          text
        )
      );
    case "0_1":
      if (isMidOrAbove) return false;
      return (
        job.experienceLevel === "ENTRY" ||
        job.experienceLevel === "INTERN" ||
        job.employmentType === "INTERNSHIP" ||
        job.employmentType === "GRADUATE" ||
        /\b(0\s*[-–to]+\s*1\s*year|0\s*years|1\s*year\s*or\s*less|up\s*to\s*1\s*year)\b/.test(text)
      );
    case "1_2":
      if (isSeniorOrLead) return false;
      return (
        job.experienceLevel === "ENTRY" ||
        job.experienceLevel === "MID" ||
        /\b(1\s*[-–to]+\s*2|0\s*[-–to]+\s*2|2\+?\s*years?)\b/.test(text)
      );
    case "2_3":
      return job.experienceLevel === "MID" || /\b(2\s*[-–to]+\s*3|3\+?\s*years?)\b/.test(text);
    case "3_5":
      return job.experienceLevel === "MID" || job.experienceLevel === "SENIOR" || /\b(3\s*[-–to]+\s*5|4\+?\s*years?)\b/.test(text);
    case "5_PLUS":
      return job.experienceLevel === "SENIOR" || job.experienceLevel === "LEAD" || /\b([5-9]|1[0-9])\+?\s*years?\b/.test(text);
  }
}
