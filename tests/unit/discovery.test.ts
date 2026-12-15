import { describe, expect, it } from "vitest";
import { deduplicateJobs } from "@/services/discovery/engine";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type NormalizedJob,
} from "@/services/discovery/types";
import { calculateJobMatch } from "@/services/matching/matcher";
import { parseResumeLocally } from "@/services/resume/parser";
import { isConfiguredSecret } from "@/lib/env";

function makeJob(overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    title: "Software Engineer",
    company: "Global Corp",
    country: "Worldwide",
    city: null,
    location: "Worldwide (Remote)",
    workMode: "REMOTE",
    employmentType: "FULL_TIME",
    experienceLevel: "MID",
    salaryRange: null,
    salaryMin: null,
    salaryMax: null,
    currency: "USD",
    requiredSkills: ["TypeScript", "React"],
    preferredSkills: [],
    skills: ["TypeScript", "React"],
    description: "Build full-stack TypeScript web applications.",
    postedAt: new Date(),
    expiresAt: null,
    applicationUrl: "https://example.com/apply",
    atsPlatform: "EXTERNAL",
    source: "REMOTIVE",
    sourceId: "123",
    ...overrides,
  };
}

describe("Worldwide job discovery normalization & deduplication", () => {
  it("strips HTML tags and infers employment type & experience level", () => {
    expect(stripHtml("<p>Hello &amp; <strong>World</strong></p>")).toBe("Hello & World");
    expect(inferEmploymentType("Internship", "SWE Intern")).toBe("INTERNSHIP");
    expect(inferExperienceLevel("Junior Frontend Developer")).toBe("ENTRY");
    expect(inferExperienceLevel("Senior Staff Engineer")).toBe("LEAD");
  });

  it("deduplicates jobs by source+sourceId and title+company", () => {
    const j1 = makeJob({ source: "REMOTIVE", sourceId: "1" });
    const j2 = makeJob({ source: "REMOTIVE", sourceId: "1" });
    const j3 = makeJob({ source: "REMOTEOK", sourceId: "99", title: "software engineer", company: "global corp" });
    const j4 = makeJob({ source: "ARBEITNOW", sourceId: "2", title: "Backend Engineer", company: "Other Co" });

    const deduped = deduplicateJobs([j1, j2, j3, j4]);
    expect(deduped).toHaveLength(2);
    expect(deduped.map((j) => j.title)).toEqual(["Software Engineer", "Backend Engineer"]);
  });

  it("flags eligibility concerns from candidate preferences in matching", () => {
    const match = calculateJobMatch(
      {
        skills: [{ name: "TypeScript", category: "TECHNICAL" }],
        educations: [{ institution: "Univ", degree: "B.S." }],
        experiences: [],
        projects: [],
        preferences: {
          excludedCompanies: ["Global Corp"],
          preferredWorkModes: ["ONSITE"],
          targetSalaryMin: 120000,
        },
      },
      {
        title: "Senior Software Engineer",
        company: "Global Corp",
        workMode: "REMOTE",
        salaryMax: 90000,
        experienceLevel: "SENIOR",
        description: "TypeScript role",
        skills: ["TypeScript"],
      }
    );

    expect(match.eligibilityConcerns.length).toBeGreaterThanOrEqual(3);
    expect(match.whyMayNotQualify.length).toBeGreaterThan(0);
  });
});

describe("Local deterministic resume parser & secret placeholder detection", () => {
  it("extracts factual contact details and skills locally without inventing data", () => {
    const sample = `Alex Morgan
alex.morgan@example.com | +1 555 234 5678
https://linkedin.com/in/alexmorgan https://github.com/alexmorgan
Skills: TypeScript, React, Next.js, PostgreSQL, Docker`;

    const parsed = parseResumeLocally(sample);
    expect(parsed.fullName).toBe("Alex Morgan");
    expect(parsed.email).toBe("alex.morgan@example.com");
    expect(parsed.links.linkedinUrl).toBe("https://linkedin.com/in/alexmorgan");
    expect(parsed.links.githubUrl).toBe("https://github.com/alexmorgan");
    expect(parsed.skills.technical).toContain("TypeScript");
    expect(parsed.skills.technical).toContain("PostgreSQL");
    expect(parsed.experiences).toEqual([]);
  });

  it("rejects placeholder API keys in isConfiguredSecret", () => {
    expect(isConfiguredSecret("sk-your-openai-api-key")).toBe(false);
    expect(isConfiguredSecret("your-upstash-rest-token")).toBe(false);
    expect(isConfiguredSecret("")).toBe(false);
    expect(isConfiguredSecret("sk-proj-TEST_PLACEHOLDER")).toBe(false);
    expect(isConfiguredSecret("test-dummy-configured-value")).toBe(true);
  });
});
