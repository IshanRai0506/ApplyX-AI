import { describe, expect, it } from "vitest";
import {
  areJobsFilterStatesEqual,
  buildJobsApiParams,
  DEFAULT_JOBS_FILTER_STATE,
  JOBS_PAGE_LIMIT,
  parseJobsFilterParams,
  serializeJobsFilterParams,
  type JobsFilterState,
} from "@/lib/jobs/filter-params";

describe("Stage 7E-E — jobs filter-params utility", () => {
  it("returns default state when URL has no parameters", () => {
    expect(parseJobsFilterParams(new URLSearchParams())).toEqual(DEFAULT_JOBS_FILTER_STATE);
  });

  it("parses valid query parameters across all supported keys", () => {
    const params = new URLSearchParams({
      q: "  backend engineer  ",
      country: "India",
      city: "Bengaluru",
      category: "BACKEND",
      experienceBucket: "FRESHER",
      remoteScope: "INDIA_REMOTE",
      workMode: "REMOTE",
      employmentType: "INTERNSHIP",
      freshness: "7d",
      techOnly: "false",
      saved: "true",
      sort: "newest",
      page: "3",
    });

    expect(parseJobsFilterParams(params)).toEqual({
      q: "backend engineer",
      country: "India",
      city: "Bengaluru",
      category: "BACKEND",
      experienceBucket: "FRESHER",
      remoteScope: "INDIA_REMOTE",
      workMode: "REMOTE",
      employmentType: "INTERNSHIP",
      freshness: "7d",
      techOnly: false,
      savedOnly: true,
      sort: "newest",
      page: 3,
    });
  });

  it("normalizes country=all and case-insensitive country/city values", () => {
    expect(parseJobsFilterParams(new URLSearchParams("country=all")).country).toBe("");
    expect(parseJobsFilterParams(new URLSearchParams("country=india&city=pune"))).toMatchObject({
      country: "India",
      city: "Pune",
    });
  });

  it("falls back safely on invalid enum values and invalid booleans", () => {
    const params = new URLSearchParams({
      country: "Atlantis",
      city: "Gotham",
      category: "INVALID_CAT",
      experienceBucket: "TEN_YEARS",
      remoteScope: "PLANET_WIDE",
      workMode: "TELEPORT",
      employmentType: "VOLUNTEER",
      freshness: "99d",
      techOnly: "maybe",
      saved: "nope",
      sort: "random",
    });

    expect(parseJobsFilterParams(params)).toEqual(DEFAULT_JOBS_FILTER_STATE);
  });

  it("parses numeric boolean variants (1/0) and rejects negative, zero, malformed, or excessive page numbers", () => {
    expect(parseJobsFilterParams(new URLSearchParams("techOnly=0&saved=1"))).toMatchObject({
      techOnly: false,
      savedOnly: true,
    });
    expect(parseJobsFilterParams(new URLSearchParams("techOnly=1&saved=0"))).toMatchObject({
      techOnly: true,
      savedOnly: false,
    });

    for (const badPage of ["-2", "0", "abc", "1.5", "101", "9999", ""]) {
      expect(parseJobsFilterParams(new URLSearchParams({ page: badPage })).page).toBe(1);
    }
    expect(parseJobsFilterParams(new URLSearchParams("page=1")).page).toBe(1);
    expect(parseJobsFilterParams(new URLSearchParams("page=100")).page).toBe(100);
  });

  it("truncates overly long search queries to 120 characters", () => {
    const longQ = "a".repeat(200);
    expect(parseJobsFilterParams(new URLSearchParams({ q: longQ })).q).toHaveLength(120);
  });

  it("omits default and empty values when serializing URL params and round-trips cleanly", () => {
    expect(serializeJobsFilterParams(DEFAULT_JOBS_FILTER_STATE).toString()).toBe("");

    const custom: JobsFilterState = {
      q: "react",
      country: "India",
      city: "Hyderabad",
      category: "FRONTEND",
      experienceBucket: "0_1",
      remoteScope: "WORLDWIDE",
      workMode: "REMOTE",
      employmentType: "FULL_TIME",
      freshness: "14d",
      techOnly: false,
      savedOnly: true,
      sort: "salary",
      page: 2,
    };

    const serialized = serializeJobsFilterParams(custom);
    expect(parseJobsFilterParams(serialized)).toEqual(custom);
    expect(serialized.get("techOnly")).toBe("false");
    expect(serialized.get("saved")).toBe("true");
    expect(serialized.get("page")).toBe("2");
  });

  it("preserves unrelated query parameters when serializing", () => {
    const existing = new URLSearchParams("tab=discovery&utm_source=email&saved=true&page=4");
    const next = serializeJobsFilterParams(DEFAULT_JOBS_FILTER_STATE, existing);

    expect(next.get("tab")).toBe("discovery");
    expect(next.get("utm_source")).toBe("email");
    expect(next.has("saved")).toBe(false);
    expect(next.has("page")).toBe(false);
  });

  it("builds explicit API params including techOnly=true and fixed page limit", () => {
    const apiParams = buildJobsApiParams({
      ...DEFAULT_JOBS_FILTER_STATE,
      remoteScope: "INDIA_REMOTE",
      page: 2,
    });

    expect(apiParams.get("techOnly")).toBe("true");
    expect(apiParams.get("remoteScope")).toBe("INDIA_REMOTE");
    expect(apiParams.get("sort")).toBe("best_match");
    expect(apiParams.get("page")).toBe("2");
    expect(apiParams.get("limit")).toBe(String(JOBS_PAGE_LIMIT));
  });

  it("compares filter states accurately with areJobsFilterStatesEqual", () => {
    const a = { ...DEFAULT_JOBS_FILTER_STATE };
    const b = { ...DEFAULT_JOBS_FILTER_STATE };
    const c = { ...DEFAULT_JOBS_FILTER_STATE, remoteScope: "WORLDWIDE" as const };
    expect(areJobsFilterStatesEqual(a, b)).toBe(true);
    expect(areJobsFilterStatesEqual(a, c)).toBe(false);
  });
});
