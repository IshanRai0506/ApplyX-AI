import { describe, expect, it } from "vitest";
import { computeJobFilterMetadata } from "@/lib/jobs/location-and-category";

describe("computeJobFilterMetadata (indexed DB parity)", () => {
  it("classifies India onsite/hybrid as tier 0 with ONSITE_OR_HYBRID scope", () => {
    const meta = computeJobFilterMetadata({
      title: "Backend Engineer",
      location: "Bengaluru, India",
      workMode: "ONSITE",
      employmentType: "FULL_TIME",
      experienceLevel: "ENTRY",
      description: "0-1 years Node.js and PostgreSQL",
    });

    expect(meta.remoteScope).toBe("ONSITE_OR_HYBRID");
    expect(meta.indiaEligibilityTier).toBe(0);
    expect(meta.jobCategory).toBe("BACKEND");
    expect(meta.isTechRole).toBe(true);
    expect(meta.experienceBuckets).toContain("FRESHER");
    expect(meta.experienceBuckets).toContain("0_1");
  });

  it("classifies India remote as tier 1 and Worldwide remote as tier 2", () => {
    const indiaRemote = computeJobFilterMetadata({
      title: "AI Engineer",
      location: "Remote, Pune, India",
      workMode: "REMOTE",
    });
    expect(indiaRemote.remoteScope).toBe("INDIA_REMOTE");
    expect(indiaRemote.indiaEligibilityTier).toBe(1);
    expect(indiaRemote.jobCategory).toBe("AI_ML");

    const worldwide = computeJobFilterMetadata({
      title: "Full Stack Developer",
      location: "Remote - Worldwide",
      workMode: "REMOTE",
    });
    expect(worldwide.remoteScope).toBe("WORLDWIDE");
    expect(worldwide.indiaEligibilityTier).toBe(2);
    expect(worldwide.jobCategory).toBe("FULL_STACK");
  });

  it("classifies ambiguous remote as tier 3 and country-restricted as tier 4", () => {
    const unknown = computeJobFilterMetadata({
      title: "Software Engineer",
      location: "Remote",
      workMode: "REMOTE",
    });
    expect(unknown.remoteScope).toBe("REMOTE_UNKNOWN");
    expect(unknown.indiaEligibilityTier).toBe(3);

    const usOnly = computeJobFilterMetadata({
      title: "Software Engineer",
      location: "Remote, US Only",
      workMode: "REMOTE",
    });
    expect(usOnly.remoteScope).toBe("COUNTRY_RESTRICTED");
    expect(usOnly.indiaEligibilityTier).toBe(4);
  });

  it("flags non-tech sales roles accurately while preserving internships", () => {
    const sales = computeJobFilterMetadata({
      title: "Account Executive",
      location: "Mumbai, India",
      workMode: "ONSITE",
    });
    expect(sales.isTechRole).toBe(false);

    const intern = computeJobFilterMetadata({
      title: "Software Engineering Intern",
      location: "Hyderabad, India",
      employmentType: "INTERNSHIP",
    });
    expect(intern.isTechRole).toBe(true);
    expect(intern.jobCategory).toBe("INTERNSHIPS");
    expect(intern.experienceBuckets).toContain("INTERNSHIP");
  });
});
