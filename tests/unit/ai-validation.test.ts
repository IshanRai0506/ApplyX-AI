import { describe, expect, it } from "vitest";
import { jobAnalysisSchema, parsedResumeSchema, tailoredResumeContentSchema } from "@/lib/validations/ai";

describe("AI structured output validation", () => {
  it("validates structured job analysis output", () => {
    const parsed = jobAnalysisSchema.safeParse({
      extractedTitle: "Software Engineer",
      technicalSkills: ["TypeScript", "Next.js"],
      keywords: ["SaaS", "PostgreSQL"],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects malformed tailored resume output missing required fields", () => {
    const parsed = tailoredResumeContentSchema.safeParse({
      summary: "Missing name and email",
    });
    expect(parsed.success).toBe(false);
  });

  it("validates parsed resume output safely with defaults", () => {
    const parsed = parsedResumeSchema.safeParse({
      fullName: "Alex Morgan",
      skills: { technical: ["Python"], soft: [], tools: [] },
    });
    expect(parsed.success).toBe(true);
  });
});
