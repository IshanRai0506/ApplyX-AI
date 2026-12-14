import { describe, expect, it } from "vitest";
import {
  buildJobSearchWhere,
  getFreshnessCutoff,
  parseJobSearchQuery,
} from "@/lib/jobs/search";
import {
  classifyJobLocation,
  inferJobCategory,
  isUnrelatedNonTechRole,
  matchesExperienceBucket,
  parseSafeDate,
} from "@/lib/jobs/location-and-category";
import { mapPackToFormFields } from "../../extension/src/field-mapper";

describe("Job search query parsing and freshness cutoffs", () => {
  it("parses '<title> at <company>' queries accurately", () => {
    const parsed = parseJobSearchQuery("Software Engineer at Stripe");
    expect(parsed.titleQuery).toBe("Software Engineer");
    expect(parsed.companyQuery).toBe("Stripe");

    const where = buildJobSearchWhere("Software Engineer at Stripe");
    expect(where).toBeDefined();
    expect(JSON.stringify(where)).toContain("Stripe");
    expect(JSON.stringify(where)).toContain("Software Engineer");
  });

  it("splits multi-word keyword queries into token AND filters", () => {
    const parsed = parseJobSearchQuery("typescript remote");
    expect(parsed.titleQuery).toBeNull();
    expect(parsed.tokens).toEqual(["typescript", "remote"]);

    const where = buildJobSearchWhere("typescript remote");
    expect(where?.AND).toHaveLength(2);
  });

  it("computes UTC freshness cutoffs cleanly", () => {
    const fixedNow = new Date("2026-06-15T12:00:00.000Z");
    expect(getFreshnessCutoff("all", fixedNow)).toBeNull();
    expect(getFreshnessCutoff("24h", fixedNow)?.toISOString()).toBe("2026-06-14T12:00:00.000Z");
    expect(getFreshnessCutoff("7d", fixedNow)?.toISOString()).toBe("2026-06-08T12:00:00.000Z");
    expect(getFreshnessCutoff("30d", fixedNow)?.toISOString()).toBe("2026-05-16T12:00:00.000Z");
  });
});

describe("Extension portal-specific adapters", () => {
  const samplePack = {
    applicationId: "app-1",
    jobTitle: "Software Engineer",
    company: "Example",
    candidate: {
      fullName: "Grace Hopper",
      email: "grace@example.com",
      phone: "+1-555-0100",
      location: "New York, NY",
      linkedinUrl: "https://linkedin.com/in/grace",
      githubUrl: "https://github.com/grace",
      portfolioUrl: "https://grace.dev",
    },
    coverLetter: "I am excited to apply.",
    answers: [],
  };

  it("maps Greenhouse fields using GREENHOUSE adapter and skips CAPTCHA/passwords", () => {
    const result = mapPackToFormFields(
      "https://boards.greenhouse.io/acme/jobs/123",
      [
        { key: "1", id: "job_application_first_name", name: "first_name", type: "text", required: true },
        { key: "2", id: "job_application_email", name: "email", type: "email", required: true },
        { key: "3", id: "g-recaptcha-response", name: "captcha", type: "textarea" },
        { key: "4", id: "user_password", name: "password", type: "password" },
      ],
      samplePack
    );

    expect(result.portal).toBe("GREENHOUSE");
    expect(result.mappings).toEqual([
      { fieldKey: "1", value: "Grace", matchedBy: "firstName" },
      { fieldKey: "2", value: "grace@example.com", matchedBy: "email" },
    ]);
    expect(result.skippedSensitive).toHaveLength(2);
  });

  it("maps Lever fields using LEVER adapter", () => {
    const result = mapPackToFormFields(
      "https://jobs.lever.co/acme/456/apply",
      [
        { key: "1", name: "name", type: "text", required: true },
        { key: "2", name: "urls[LinkedIn]", type: "url" },
      ],
      samplePack
    );

    expect(result.portal).toBe("LEVER");
    expect(result.mappings).toEqual([
      { fieldKey: "1", value: "Grace Hopper", matchedBy: "fullName" },
      { fieldKey: "2", value: "https://linkedin.com/in/grace", matchedBy: "linkedinUrl" },
    ]);
  });
});

describe("Phase 4 — India-first location, category, and date honesty", () => {
  it("distinguishes Indian cities, Worldwide remote, and country-restricted remote jobs", () => {
    const blr = classifyJobLocation("Bangalore, India", true);
    expect(blr.country).toBe("India");
    expect(blr.city).toBe("Bengaluru");
    expect(blr.remoteScope).toBe("INDIA_REMOTE");

    const usOnly = classifyJobLocation("USA Only", true);
    expect(usOnly.country).toBe("USA");
    expect(usOnly.remoteScope).toBe("COUNTRY_RESTRICTED");

    const anywhere = classifyJobLocation("Remote - Worldwide", true);
    expect(anywhere.country).toBe("Worldwide");
    expect(anywhere.remoteScope).toBe("WORLDWIDE");
  });

  it("never invents publication dates when missing or invalid", () => {
    expect(parseSafeDate(null)).toBeNull();
    expect(parseSafeDate("")).toBeNull();
    expect(parseSafeDate("not-a-date")).toBeNull();
    expect(parseSafeDate("2026-12-01T00:00:00Z")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("infers job categories, filters non-tech sales roles, and matches experience buckets", () => {
    expect(inferJobCategory("Senior Backend Engineer", "PostgreSQL APIs")).toBe("BACKEND");
    expect(inferJobCategory("AI/ML Research Intern", "", "INTERNSHIP")).toBe("INTERNSHIPS");
    expect(isUnrelatedNonTechRole("Enterprise Account Executive")).toBe(true);
    expect(isUnrelatedNonTechRole("Full Stack Software Engineer")).toBe(false);

    expect(
      matchesExperienceBucket(
        {
          title: "Graduate Software Engineer",
          description: "0-1 years experience for freshers",
          experienceLevel: "ENTRY",
          employmentType: "GRADUATE",
        },
        "FRESHER"
      )
    ).toBe(true);
  });
});
