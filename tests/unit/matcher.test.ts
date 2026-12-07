import { describe, expect, it } from "vitest";
import { calculateJobMatch } from "@/services/matching/matcher";

describe("calculateJobMatch", () => {
  it("computes an explainable weighted score and identifies matched/missing skills", () => {
    const result = calculateJobMatch(
      {
        summary: "Full-stack engineer experienced with TypeScript, React, and PostgreSQL.",
        skills: [
          { name: "TypeScript", category: "TECHNICAL" },
          { name: "React", category: "TECHNICAL" },
          { name: "PostgreSQL", category: "TECHNICAL" },
        ],
        educations: [{ institution: "State University", degree: "B.S.", fieldOfStudy: "Computer Science" }],
        experiences: [
          {
            company: "Acme Tech",
            title: "Software Engineer",
            description: "Built React and TypeScript web applications.",
            highlights: ["Implemented PostgreSQL queries"],
          },
        ],
        projects: [
          {
            name: "ApplyX Prototype",
            technologies: ["TypeScript", "Next.js"],
            highlights: ["Built REST APIs"],
          },
        ],
      },
      {
        title: "Full-Stack Software Engineer",
        description: "Looking for TypeScript, React, PostgreSQL, and Kubernetes experience.",
        skills: ["TypeScript", "React", "PostgreSQL", "Kubernetes"],
        experienceLevel: "MID",
        educationRequirements: "Computer Science",
      }
    );

    expect(result.overallScore).toBeGreaterThanOrEqual(60);
    expect(result.overallScore).toBeLessThanOrEqual(100);
    expect(result.matchedSkills).toEqual(["TypeScript", "React", "PostgreSQL"]);
    expect(result.missingSkills).toEqual(["Kubernetes"]);
    expect(result.technicalSkillScore).toBe(75);
    expect(result.explanation).toContain("not an employer ATS score");
  });

  it("handles an empty candidate profile honestly without inventing qualifications", () => {
    const result = calculateJobMatch(
      {
        skills: [],
        educations: [],
        experiences: [],
        projects: [],
      },
      {
        title: "Senior Backend Engineer",
        description: "Requires Go, Rust, and Distributed Systems.",
        skills: ["Go", "Rust"],
        experienceLevel: "SENIOR",
      }
    );

    expect(result.matchedSkills).toEqual([]);
    expect(result.missingSkills).toEqual(["Go", "Rust"]);
    expect(result.overallScore).toBeLessThan(30);
    expect(result.gaps.length).toBeGreaterThan(0);
  });
});
