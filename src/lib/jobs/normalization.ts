import { createHash } from "node:crypto";
import type { WorkMode } from "@prisma/client";
import { classifyJobLocation } from "./location-and-category";

const TRACKING_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
  "gh_src",
  "lever-source",
  "ashby_jid",
  "source",
];

const COMPANY_SUFFIX_REGEX =
  /(?:,?\s+(?:pvt\.?\s*ltd\.?|private\s+limited|inc\.?|incorporated|llc|l\.l\.c\.|ltd\.?|limited|corp\.?|corporation|gmbh|plc|co\.?))+$/i;

export function normalizeCompanyName(company: string): string {
  let cleaned = company
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ");

  // Strip trailing corporate suffixes iteratively without mangling core name
  let prev = "";
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(COMPANY_SUFFIX_REGEX, "").trim();
  }

  return cleaned.replace(/[.,;:]+$/g, "").replace(/\s+/g, " ").trim();
}

export function normalizeJobTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[/\\(),|]+/g, " ")
    .replace(/\s*[-–—]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeLocationKey(input: {
  country?: string | null;
  city?: string | null;
  location?: string | null;
  workMode?: WorkMode | null;
}): string {
  const isRemoteHint = input.workMode === "REMOTE";
  const locInfo = classifyJobLocation(
    input.location || [input.city, input.country].filter(Boolean).join(", "),
    isRemoteHint
  );

  const country = (input.country || locInfo.country || "unspecified").trim().toLowerCase();
  const city = (input.city || locInfo.city || "unspecified").trim().toLowerCase();

  if (
    isRemoteHint ||
    locInfo.remoteScope === "WORLDWIDE" ||
    locInfo.remoteScope === "INDIA_REMOTE"
  ) {
    return city !== "unspecified"
      ? `remote::${country}::${city}`
      : `remote::${country}`;
  }

  return `onsite::${country}::${city}`;
}

const IDENTIFYING_QUERY_PARAMS = new Set(["gh_jid", "jobid"]);

export function normalizeApplicationUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const trackingSet = new Set(TRACKING_PARAMS.map((p) => p.toLowerCase()));
    const kept: Array<[string, string]> = [];
    for (const [rawKey, rawValue] of parsed.searchParams.entries()) {
      const key = rawKey.trim().toLowerCase();
      const value = rawValue;
      if (!key || !value || trackingSet.has(key)) continue;
      if (IDENTIFYING_QUERY_PARAMS.has(key)) {
        kept.push([key, value]);
      }
    }
    kept.sort(([kA, vA], [kB, vB]) =>
      kA !== kB ? (kA < kB ? -1 : 1) : vA < vB ? -1 : vA > vB ? 1 : 0
    );
    const normalizedParams = new URLSearchParams();
    for (const [key, value] of kept) {
      normalizedParams.append(key, value);
    }
    const pathname =
      parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
    const query = normalizedParams.toString();
    return `${parsed.origin}${pathname}`.toLowerCase() + (query ? `?${query}` : "");
  } catch {
    return url.trim().toLowerCase();
  }
}

export function computeCanonicalJobKey(input: {
  title: string;
  company: string;
  country?: string | null;
  city?: string | null;
  location?: string | null;
  workMode?: WorkMode | null;
}): string {
  const normCompany = normalizeCompanyName(input.company);
  const normTitle = normalizeJobTitle(input.title);
  const normLocation = normalizeLocationKey(input);
  const raw = `${normCompany}::${normTitle}::${normLocation}`;
  return createHash("sha256").update(raw).digest("hex");
}

export interface ParsedSalaryInfo {
  salaryRange: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
}

function detectExplicitCurrency(text: string): string | null {
  if (/₹|\binr\b|\brs\.?\b|\blpa\b|\blakhs?\b/i.test(text)) return "INR";
  if (/€|\beur\b/i.test(text)) return "EUR";
  if (/£|\bgbp\b/i.test(text)) return "GBP";
  if (/\bcad\b|ca\$/i.test(text)) return "CAD";
  if (/\baud\b|a\$/i.test(text)) return "AUD";
  if (/\bsgd\b|s\$/i.test(text)) return "SGD";
  if (/\$|\busd\b|us\$/i.test(text)) return "USD";
  return null;
}

export function parseSalaryInfo(
  rawSalary: string | null | undefined,
  options?: {
    min?: number | null;
    max?: number | null;
    currency?: string | null;
  }
): ParsedSalaryInfo {
  const salaryRange = rawSalary?.trim() || null;
  const detectedCurrency =
    (salaryRange ? detectExplicitCurrency(salaryRange) : null) ??
    options?.currency ??
    null;

  // Use explicit numeric bounds when supplied by structured APIs (e.g. RemoteOK)
  const optMin =
    typeof options?.min === "number" && Number.isFinite(options.min) && options.min > 0
      ? Math.round(options.min)
      : null;
  const optMax =
    typeof options?.max === "number" && Number.isFinite(options.max) && options.max > 0
      ? Math.round(options.max)
      : null;

  if (optMin !== null || optMax !== null) {
    const min = optMin ?? optMax;
    const max = optMax ?? optMin;
    if (min !== null && max !== null && min <= max) {
      return {
        salaryRange:
          salaryRange ??
          (detectedCurrency === "USD"
            ? `$${min.toLocaleString()} - $${max.toLocaleString()}`
            : `${min.toLocaleString()} - ${max.toLocaleString()}${detectedCurrency ? ` ${detectedCurrency}` : ""}`),
        salaryMin: min,
        salaryMax: max,
        currency: detectedCurrency,
      };
    }
    return { salaryRange, salaryMin: null, salaryMax: null, currency: detectedCurrency };
  }

  if (!salaryRange) {
    return { salaryRange: null, salaryMin: null, salaryMax: null, currency: detectedCurrency };
  }

  // Do not mix hourly/monthly/daily/weekly units into annual numeric salaryMin/salaryMax
  const hasNonAnnualUnit =
    /(\/\s*(hr|hour|mo|month|wk|week|day)|\b(hourly|per hour|monthly|per month|weekly|daily)\b)/i.test(
      salaryRange
    );
  const hasAnnualUnit = /(\b(lpa|lakhs?|pa|p\.a\.|annum|annual|yearly|per year)\b|\/\s*(yr|year))/i.test(
    salaryRange
  );

  if (hasNonAnnualUnit) {
    return {
      salaryRange,
      salaryMin: null,
      salaryMax: null,
      currency: detectedCurrency,
    };
  }

  const isLpa = /\blpa\b|\blakhs?\b/i.test(salaryRange);
  const matches = Array.from(
    salaryRange.matchAll(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|K)?/g)
  );

  const values: number[] = [];
  for (const m of matches) {
    const num = Number((m[1] ?? "").replace(/,/g, ""));
    if (!Number.isFinite(num) || num <= 0) continue;
    const hasK = Boolean(m[2]);
    let normalized = num;
    if (isLpa) {
      normalized = Math.round(num * 100_000);
    } else if (hasK) {
      normalized = Math.round(num * 1_000);
    } else {
      normalized = Math.round(num);
    }
    // Ignore tiny unscaled numbers unless explicitly marked LPA/K or annual
    if (normalized >= 10_000 || (hasAnnualUnit && normalized >= 1_000)) {
      values.push(normalized);
    }
  }

  if (values.length === 0) {
    return { salaryRange, salaryMin: null, salaryMax: null, currency: detectedCurrency };
  }

  const min = values[0]!;
  const max = values.length > 1 ? values[1]! : min;
  if (min <= 0 || max < min) {
    return { salaryRange, salaryMin: null, salaryMax: null, currency: detectedCurrency };
  }

  return {
    salaryRange,
    salaryMin: min,
    salaryMax: max,
    currency: detectedCurrency,
  };
}
