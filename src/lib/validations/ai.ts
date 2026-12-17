import { z } from "zod";

export const parsedResumeSchema = z.object({
  fullName: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  links: z
    .object({
      linkedinUrl: z.string().nullable().optional(),
      githubUrl: z.string().nullable().optional(),
      portfolioUrl: z.string().nullable().optional(),
    })
    .nullish()
    .transform((v) => v ?? {}),
  educations: z
    .array(
      z.object({
        institution: z.string(),
        degree: z.string(),
        fieldOfStudy: z.string().nullable().optional(),
        startDate: z.string().nullable().optional(),
        endDate: z.string().nullable().optional(),
        gpa: z.string().nullable().optional(),
      })
    )
    .nullish()
    .transform((v) => v ?? []),
  experiences: z
    .array(
      z.object({
        company: z.string(),
        title: z.string(),
        location: z.string().nullable().optional(),
        startDate: z.string().nullable().optional(),
        endDate: z.string().nullable().optional(),
        isCurrent: z.boolean().nullish().transform((v) => Boolean(v)),
        highlights: z.array(z.string()).nullish().transform((v) => v ?? []),
      })
    )
    .nullish()
    .transform((v) => v ?? []),
  projects: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().nullable().optional(),
        technologies: z.array(z.string()).nullish().transform((v) => v ?? []),
        highlights: z.array(z.string()).nullish().transform((v) => v ?? []),
      })
    )
    .nullish()
    .transform((v) => v ?? []),
  skills: z.preprocess(
    (val) => {
      if (Array.isArray(val)) {
        return { technical: val.filter((x): x is string => typeof x === "string"), soft: [], tools: [] };
      }
      if (val && typeof val === "object") return val;
      return { technical: [], soft: [], tools: [] };
    },
    z.object({
      technical: z.array(z.string()).nullish().transform((v) => v ?? []),
      soft: z.array(z.string()).nullish().transform((v) => v ?? []),
      tools: z.array(z.string()).nullish().transform((v) => v ?? []),
    })
  ),
  certifications: z
    .array(
      z.object({
        name: z.string(),
        issuer: z.string().nullish().transform((v) => v ?? "Unknown"),
        issueDate: z.string().nullable().optional(),
      })
    )
    .nullish()
    .transform((v) => v ?? []),
  achievements: z.array(z.string()).nullish().transform((v) => v ?? []),
});

export type ParsedResumeData = z.infer<typeof parsedResumeSchema>;

export const jobAnalysisSchema = z.object({
  extractedTitle: z.string().min(1),
  extractedCompany: z.string().nullable().optional(),
  extractedLocation: z.string().nullable().optional(),
  employmentType: z.string().nullable().optional(),
  experienceRequirements: z.string().nullable().optional(),
  educationRequirements: z.string().nullable().optional(),
  technicalSkills: z.array(z.string()).nullish().transform((v) => v ?? []),
  softSkills: z.array(z.string()).nullish().transform((v) => v ?? []),
  requiredQualifications: z.array(z.string()).nullish().transform((v) => v ?? []),
  preferredQualifications: z.array(z.string()).nullish().transform((v) => v ?? []),
  responsibilities: z.array(z.string()).nullish().transform((v) => v ?? []),
  keywords: z.array(z.string()).nullish().transform((v) => v ?? []),
  applicationUrl: z.string().nullable().optional(),
});

export type JobAnalysisOutput = z.infer<typeof jobAnalysisSchema>;

export const tailoredResumeContentSchema = z.object({
  fullName: z.string(),
  email: z.string(),
  phone: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  links: z.array(z.string()).default([]),
  summary: z.string(),
  skills: z.array(z.string()),
  experiences: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      location: z.string().nullable().optional(),
      startDate: z.string().nullable().optional(),
      endDate: z.string().nullable().optional(),
      highlights: z.array(z.string()),
    })
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      technologies: z.array(z.string()).default([]),
      highlights: z.array(z.string()),
    })
  ),
  educations: z.array(
    z.object({
      institution: z.string(),
      degree: z.string(),
      fieldOfStudy: z.string().nullable().optional(),
      endDate: z.string().nullable().optional(),
      gpa: z.string().nullable().optional(),
    })
  ),
  certifications: z.array(z.string()).default([]),
  missingKeywords: z.array(z.string()).default([]),
  missingMetricsQuestions: z.array(z.string()).default([]),
});

export type TailoredResumeContent = z.infer<typeof tailoredResumeContentSchema>;

export const coverLetterOutputSchema = z.object({
  subject: z.string().optional(),
  content: z.string().min(50),
});

export const applicationAnswerOutputSchema = z.object({
  answer: z.string().min(10),
  groundedFactsUsed: z.array(z.string()).default([]),
});

const INTERVIEW_CATEGORIES = new Set([
  "TECHNICAL",
  "HR",
  "BEHAVIORAL",
  "PROJECT",
  "ROLE_SPECIFIC",
] as const);

export const interviewQuestionsOutputSchema = z.object({
  questions: z
    .array(
      z.object({
        category: z.preprocess((val) => {
          const upper = typeof val === "string" ? val.trim().toUpperCase().replace(/\s+/g, "_") : "TECHNICAL";
          if (INTERVIEW_CATEGORIES.has(upper as "TECHNICAL")) return upper;
          if (upper.includes("BEHAV")) return "BEHAVIORAL";
          if (upper.includes("PROJ")) return "PROJECT";
          if (upper.includes("HR") || upper.includes("CULTURE")) return "HR";
          if (upper.includes("ROLE")) return "ROLE_SPECIFIC";
          return "TECHNICAL";
        }, z.enum(["TECHNICAL", "HR", "BEHAVIORAL", "PROJECT", "ROLE_SPECIFIC"])),
        question: z.string().min(1),
        framework: z.string().nullish().transform((v) => v || "STAR (Situation, Task, Action, Result)"),
        sampleAnswer: z.string().nullish().transform((v) => v || "Ground your answer in verified experience."),
      })
    )
    .min(1),
});

export const interviewFeedbackOutputSchema = z.object({
  score: z.number().int().min(1).max(10),
  strengths: z.array(z.string()).default([]),
  improvements: z.array(z.string()).default([]),
  feedbackSummary: z.string(),
});

export const jobMatchInsightSchema = z.object({
  explanation: z.string().min(10),
  skillGaps: z.array(z.string()).nullish().transform((v) => v ?? []),
  learningAreas: z.array(z.string()).nullish().transform((v) => v ?? []),
});

export const careerInsightsOutputSchema = z.object({
  targetRoles: z
    .array(z.string())
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : ["Software Engineer"])),
  strengths: z.array(z.string()).nullish().transform((v) => v ?? []),
  skillGaps: z.array(z.string()).nullish().transform((v) => v ?? []),
  actionPlan: z.array(z.string()).nullish().transform((v) => v ?? []),
  jobRecommendations: z
    .array(
      z.object({
        jobId: z.string().nullish().transform((v) => v ?? ""),
        title: z.string().nullish().transform((v) => v ?? ""),
        company: z.string().nullish().transform((v) => v ?? ""),
        fitReason: z.string().nullish().transform((v) => v || "Aligned with your profile skills."),
        priority: z.preprocess(
          (val) => (typeof val === "string" ? val.trim().toUpperCase() : "MEDIUM"),
          z.enum(["HIGH", "MEDIUM", "LOW"]).catch("MEDIUM")
        ),
      })
    )
    .nullish()
    .transform((v) => v ?? []),
});
