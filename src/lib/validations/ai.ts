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
    .optional()
    .default({}),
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
    .default([]),
  experiences: z
    .array(
      z.object({
        company: z.string(),
        title: z.string(),
        location: z.string().nullable().optional(),
        startDate: z.string().nullable().optional(),
        endDate: z.string().nullable().optional(),
        isCurrent: z.boolean().optional().default(false),
        highlights: z.array(z.string()).default([]),
      })
    )
    .default([]),
  projects: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().nullable().optional(),
        technologies: z.array(z.string()).default([]),
        highlights: z.array(z.string()).default([]),
      })
    )
    .default([]),
  skills: z
    .object({
      technical: z.array(z.string()).default([]),
      soft: z.array(z.string()).default([]),
      tools: z.array(z.string()).default([]),
    })
    .default({ technical: [], soft: [], tools: [] }),
  certifications: z
    .array(
      z.object({
        name: z.string(),
        issuer: z.string().optional().default("Unknown"),
        issueDate: z.string().nullable().optional(),
      })
    )
    .default([]),
  achievements: z.array(z.string()).default([]),
});

export type ParsedResumeData = z.infer<typeof parsedResumeSchema>;

export const jobAnalysisSchema = z.object({
  extractedTitle: z.string().min(1),
  extractedCompany: z.string().nullable().optional(),
  extractedLocation: z.string().nullable().optional(),
  employmentType: z.string().nullable().optional(),
  experienceRequirements: z.string().nullable().optional(),
  educationRequirements: z.string().nullable().optional(),
  technicalSkills: z.array(z.string()).default([]),
  softSkills: z.array(z.string()).default([]),
  requiredQualifications: z.array(z.string()).default([]),
  preferredQualifications: z.array(z.string()).default([]),
  responsibilities: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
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

export const interviewQuestionsOutputSchema = z.object({
  questions: z
    .array(
      z.object({
        category: z.enum(["TECHNICAL", "HR", "BEHAVIORAL", "PROJECT", "ROLE_SPECIFIC"]),
        question: z.string(),
        framework: z.string(),
        sampleAnswer: z.string(),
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
