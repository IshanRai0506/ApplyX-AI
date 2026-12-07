import { describe, expect, it } from "vitest";
import { validateStatusTransition } from "@/services/applications/status";
import { detectAtsPlatform, evaluateApplicationReadiness } from "@/services/applications/readiness";

describe("application status transitions", () => {
  it("blocks marking SUBMITTED without explicit user confirmation", () => {
    const res = validateStatusTransition({
      from: "READY_TO_APPLY",
      to: "SUBMITTED",
      userConfirmed: false,
    });
    expect(res.valid).toBe(false);
    expect(res.error).toContain("explicit user confirmation");
  });

  it("allows SUBMITTED when userConfirmed is true", () => {
    const res = validateStatusTransition({
      from: "READY_TO_APPLY",
      to: "SUBMITTED",
      userConfirmed: true,
    });
    expect(res.valid).toBe(true);
  });

  it("blocks invalid backward transitions from REJECTED", () => {
    const res = validateStatusTransition({
      from: "REJECTED",
      to: "INTERVIEW",
      userConfirmed: true,
    });
    expect(res.valid).toBe(false);
  });
});

describe("application readiness & ATS detection", () => {
  it("flags missing required personal details and tailored resume", () => {
    const report = evaluateApplicationReadiness({
      fullName: "",
      email: "user@example.com",
      phone: null,
      hasVerifiedResumeOrProfile: false,
      hasTailoredResume: false,
      hasCoverLetter: false,
      coverLetterRequired: true,
      applicationUrl: null,
      answeredQuestionsCount: 0,
      requiredQuestionsCount: 2,
    });
    expect(report.ready).toBe(false);
    expect(report.missingRequired.length).toBeGreaterThanOrEqual(3);
  });

  it("detects supported ATS platforms accurately", () => {
    expect(detectAtsPlatform("https://boards.greenhouse.io/acme/jobs/123").platform).toBe("GREENHOUSE");
    expect(detectAtsPlatform("https://jobs.lever.co/acme/123").platform).toBe("LEVER");
    expect(detectAtsPlatform("https://apply.workable.com/acme/j/123").platform).toBe("WORKABLE");
    expect(detectAtsPlatform("https://careers.example.com/123").platform).toBe("EXTERNAL");
  });
});
