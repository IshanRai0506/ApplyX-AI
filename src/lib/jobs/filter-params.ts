import {
  INDIA_CITIES,
  JOB_CATEGORIES,
  SUPPORTED_COUNTRIES,
  type ExperienceBucket,
  type RemoteScope,
} from "./location-and-category";

export const JOBS_PAGE_LIMIT = 24;
export const JOBS_MAX_PAGE = 100;
export const JOBS_MAX_QUERY_LENGTH = 120;

export const REMOTE_SCOPE_OPTIONS: ReadonlyArray<{
  value: RemoteScope;
  label: string;
}> = [
  { value: "WORLDWIDE", label: "Remote Worldwide" },
  { value: "INDIA_REMOTE", label: "Remote (India)" },
  { value: "COUNTRY_RESTRICTED", label: "Remote (Country Restricted)" },
  { value: "REMOTE_UNKNOWN", label: "Remote (Eligibility Unspecified)" },
  { value: "ONSITE_OR_HYBRID", label: "Onsite / Hybrid" },
];

export const EXPERIENCE_BUCKET_VALUES: readonly ExperienceBucket[] = [
  "INTERNSHIP",
  "FRESHER",
  "0_1",
  "1_2",
  "2_3",
  "3_5",
  "5_PLUS",
];

export const WORK_MODE_VALUES = ["REMOTE", "HYBRID", "ONSITE"] as const;
export type JobsWorkMode = (typeof WORK_MODE_VALUES)[number];

export const EMPLOYMENT_TYPE_VALUES = [
  "FULL_TIME",
  "PART_TIME",
  "INTERNSHIP",
  "CONTRACT",
  "FREELANCE",
  "GRADUATE",
] as const;
export type JobsEmploymentType = (typeof EMPLOYMENT_TYPE_VALUES)[number];

export const FRESHNESS_VALUES = ["24h", "3d", "7d", "14d", "30d", "all"] as const;
export type JobsFreshness = (typeof FRESHNESS_VALUES)[number];

export const SORT_VALUES = [
  "best_match",
  "newest",
  "salary",
  "remote",
  "closing_soon",
  "deadline",
  "title",
] as const;
export type JobsSort = (typeof SORT_VALUES)[number];

const REMOTE_SCOPE_SET = new Set<string>(REMOTE_SCOPE_OPTIONS.map((o) => o.value));
const EXPERIENCE_BUCKET_SET = new Set<string>(EXPERIENCE_BUCKET_VALUES);
const WORK_MODE_SET = new Set<string>(WORK_MODE_VALUES);
const EMPLOYMENT_TYPE_SET = new Set<string>(EMPLOYMENT_TYPE_VALUES);
const FRESHNESS_SET = new Set<string>(FRESHNESS_VALUES);
const SORT_SET = new Set<string>(SORT_VALUES);
const CATEGORY_SET = new Set<string>(JOB_CATEGORIES.map((c) => c.id));
const COUNTRY_MAP = new Map<string, string>(
  SUPPORTED_COUNTRIES.map((c) => [c.toLowerCase(), c])
);
const CITY_MAP = new Map<string, string>(
  INDIA_CITIES.map((c) => [c.toLowerCase(), c])
);

export const MANAGED_JOBS_FILTER_KEYS = [
  "q",
  "country",
  "city",
  "category",
  "experienceBucket",
  "remoteScope",
  "workMode",
  "employmentType",
  "freshness",
  "techOnly",
  "saved",
  "sort",
  "page",
] as const;

export interface JobsFilterState {
  q: string;
  country: string;
  city: string;
  category: string;
  experienceBucket: "" | ExperienceBucket;
  remoteScope: "" | RemoteScope;
  workMode: "" | JobsWorkMode;
  employmentType: "" | JobsEmploymentType;
  freshness: JobsFreshness;
  techOnly: boolean;
  savedOnly: boolean;
  sort: JobsSort;
  page: number;
}

export const DEFAULT_JOBS_FILTER_STATE: JobsFilterState = {
  q: "",
  country: "",
  city: "",
  category: "",
  experienceBucket: "",
  remoteScope: "",
  workMode: "",
  employmentType: "",
  freshness: "all",
  techOnly: true,
  savedOnly: false,
  sort: "best_match",
  page: 1,
};

interface SearchParamsLike {
  get(name: string): string | null;
  entries(): IterableIterator<[string, string]>;
}

function parseBooleanParam(raw: string | null, fallback: boolean): boolean {
  if (raw === null) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return fallback;
}

function parsePageParam(raw: string | null): number {
  if (raw === null) return 1;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > JOBS_MAX_PAGE) {
    return 1;
  }
  return parsed;
}

export function parseJobsFilterParams(searchParams: SearchParamsLike): JobsFilterState {
  const rawQ = searchParams.get("q")?.trim() ?? "";
  const q = rawQ.slice(0, JOBS_MAX_QUERY_LENGTH);

  const rawCountry = searchParams.get("country")?.trim().toLowerCase() ?? "";
  const country =
    !rawCountry || rawCountry === "all" ? "" : COUNTRY_MAP.get(rawCountry) ?? "";

  const rawCity = searchParams.get("city")?.trim().toLowerCase() ?? "";
  const city = CITY_MAP.get(rawCity) ?? "";

  const rawCategory = searchParams.get("category")?.trim() ?? "";
  const category = CATEGORY_SET.has(rawCategory) ? rawCategory : "";

  const rawExp = searchParams.get("experienceBucket")?.trim() ?? "";
  const experienceBucket = EXPERIENCE_BUCKET_SET.has(rawExp)
    ? (rawExp as ExperienceBucket)
    : "";

  const rawRemoteScope = searchParams.get("remoteScope")?.trim() ?? "";
  const remoteScope = REMOTE_SCOPE_SET.has(rawRemoteScope)
    ? (rawRemoteScope as RemoteScope)
    : "";

  const rawWorkMode = searchParams.get("workMode")?.trim() ?? "";
  const workMode = WORK_MODE_SET.has(rawWorkMode) ? (rawWorkMode as JobsWorkMode) : "";

  const rawEmploymentType = searchParams.get("employmentType")?.trim() ?? "";
  const employmentType = EMPLOYMENT_TYPE_SET.has(rawEmploymentType)
    ? (rawEmploymentType as JobsEmploymentType)
    : "";

  const rawFreshness = searchParams.get("freshness")?.trim() ?? "";
  const freshness = FRESHNESS_SET.has(rawFreshness)
    ? (rawFreshness as JobsFreshness)
    : DEFAULT_JOBS_FILTER_STATE.freshness;

  const techOnly = parseBooleanParam(
    searchParams.get("techOnly"),
    DEFAULT_JOBS_FILTER_STATE.techOnly
  );
  const savedOnly = parseBooleanParam(
    searchParams.get("saved"),
    DEFAULT_JOBS_FILTER_STATE.savedOnly
  );

  const rawSort = searchParams.get("sort")?.trim() ?? "";
  const sort = SORT_SET.has(rawSort)
    ? (rawSort as JobsSort)
    : DEFAULT_JOBS_FILTER_STATE.sort;

  const page = parsePageParam(searchParams.get("page"));

  return {
    q,
    country,
    city,
    category,
    experienceBucket,
    remoteScope,
    workMode,
    employmentType,
    freshness,
    techOnly,
    savedOnly,
    sort,
    page,
  };
}

export function serializeJobsFilterParams(
  state: JobsFilterState,
  existingParams?: SearchParamsLike
): URLSearchParams {
  const params = new URLSearchParams();

  if (existingParams) {
    const managed = new Set<string>(MANAGED_JOBS_FILTER_KEYS);
    for (const [key, value] of existingParams.entries()) {
      if (!managed.has(key)) {
        params.append(key, value);
      }
    }
  }

  const trimmedQ = state.q.trim().slice(0, JOBS_MAX_QUERY_LENGTH);
  if (trimmedQ) params.set("q", trimmedQ);
  if (state.country) params.set("country", state.country);
  if (state.city) params.set("city", state.city);
  if (state.category) params.set("category", state.category);
  if (state.experienceBucket) params.set("experienceBucket", state.experienceBucket);
  if (state.remoteScope) params.set("remoteScope", state.remoteScope);
  if (state.workMode) params.set("workMode", state.workMode);
  if (state.employmentType) params.set("employmentType", state.employmentType);
  if (state.freshness !== DEFAULT_JOBS_FILTER_STATE.freshness) {
    params.set("freshness", state.freshness);
  }
  if (state.techOnly !== DEFAULT_JOBS_FILTER_STATE.techOnly) {
    params.set("techOnly", String(state.techOnly));
  }
  if (state.savedOnly) params.set("saved", "true");
  if (state.sort !== DEFAULT_JOBS_FILTER_STATE.sort) params.set("sort", state.sort);
  if (state.page > 1) params.set("page", String(state.page));

  return params;
}

export function buildJobsApiParams(state: JobsFilterState): URLSearchParams {
  const params = new URLSearchParams();
  const trimmedQ = state.q.trim().slice(0, JOBS_MAX_QUERY_LENGTH);
  if (trimmedQ) params.set("q", trimmedQ);
  if (state.country) params.set("country", state.country);
  if (state.city) params.set("city", state.city);
  if (state.category) params.set("category", state.category);
  if (state.experienceBucket) params.set("experienceBucket", state.experienceBucket);
  if (state.remoteScope) params.set("remoteScope", state.remoteScope);
  if (state.workMode) params.set("workMode", state.workMode);
  if (state.employmentType) params.set("employmentType", state.employmentType);
  if (state.freshness && state.freshness !== "all") {
    params.set("freshness", state.freshness);
  }
  if (state.techOnly) params.set("techOnly", "true");
  if (state.savedOnly) params.set("saved", "true");
  if (state.sort) params.set("sort", state.sort);
  params.set("page", String(state.page));
  params.set("limit", String(JOBS_PAGE_LIMIT));
  return params;
}

export function areJobsFilterStatesEqual(
  a: JobsFilterState,
  b: JobsFilterState
): boolean {
  return (
    a.q === b.q &&
    a.country === b.country &&
    a.city === b.city &&
    a.category === b.category &&
    a.experienceBucket === b.experienceBucket &&
    a.remoteScope === b.remoteScope &&
    a.workMode === b.workMode &&
    a.employmentType === b.employmentType &&
    a.freshness === b.freshness &&
    a.techOnly === b.techOnly &&
    a.savedOnly === b.savedOnly &&
    a.sort === b.sort &&
    a.page === b.page
  );
}
