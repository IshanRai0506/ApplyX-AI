import { z } from "zod";

export const provenanceEnum = z.enum([
  "USER_PROVIDED",
  "PARSED_PENDING",
  "AI_SUGGESTED",
  "USER_APPROVED",
]);

export const employmentTypeEnum = z.enum([
  "FULL_TIME",
  "PART_TIME",
  "INTERNSHIP",
  "CONTRACT",
  "FREELANCE",
  "GRADUATE",
]);

export const workModeEnum = z.enum(["REMOTE", "HYBRID", "ONSITE"]);

const optionalUrl = z
  .string()
  .trim()
  .refine((val) => val === "" || /^https?:\/\/.+/.test(val), {
    message: "Must be a valid http(s) URL",
  })
  .optional()
  .nullable();

export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(40).optional().nullable(),
  location: z.string().trim().max(120).optional().nullable(),
  headline: z.string().trim().max(180).optional().nullable(),
  summary: z.string().trim().max(3000).optional().nullable(),
  summaryProvenance: provenanceEnum.optional(),
  portfolioUrl: optionalUrl,
  githubUrl: optionalUrl,
  linkedinUrl: optionalUrl,
  websiteUrl: optionalUrl,
  languages: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  achievements: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  onboardingCompleted: z.boolean().optional(),
  onboardingStep: z.number().int().min(0).max(10).optional(),
});

export const educationInputSchema = z.object({
  institution: z.string().trim().min(1, "Institution is required").max(160),
  degree: z.string().trim().min(1, "Degree is required").max(160),
  fieldOfStudy: z.string().trim().max(160).optional().nullable(),
  startDate: z.string().trim().max(40).optional().nullable(),
  endDate: z.string().trim().max(40).optional().nullable(),
  isCurrent: z.boolean().optional().default(false),
  gpa: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(1500).optional().nullable(),
  displayOrder: z.number().int().min(0).optional().default(0),
  provenance: provenanceEnum.optional().default("USER_PROVIDED"),
  verified: z.boolean().optional().default(true),
});

export const experienceInputSchema = z.object({
  company: z.string().trim().min(1, "Company is required").max(160),
  title: z.string().trim().min(1, "Job title is required").max(160),
  employmentType: employmentTypeEnum.optional().default("FULL_TIME"),
  location: z.string().trim().max(120).optional().nullable(),
  workMode: workModeEnum.optional().nullable(),
  startDate: z.string().trim().max(40).optional().nullable(),
  endDate: z.string().trim().max(40).optional().nullable(),
  isCurrent: z.boolean().optional().default(false),
  description: z.string().trim().max(3000).optional().nullable(),
  highlights: z.array(z.string().trim().min(1).max(500)).max(15).optional().default([]),
  displayOrder: z.number().int().min(0).optional().default(0),
  provenance: provenanceEnum.optional().default("USER_PROVIDED"),
  verified: z.boolean().optional().default(true),
});

export const projectInputSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(160),
  role: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(2500).optional().nullable(),
  highlights: z.array(z.string().trim().min(1).max(500)).max(12).optional().default([]),
  technologies: z.array(z.string().trim().min(1).max(60)).max(30).optional().default([]),
  repoUrl: optionalUrl,
  liveUrl: optionalUrl,
  startDate: z.string().trim().max(40).optional().nullable(),
  endDate: z.string().trim().max(40).optional().nullable(),
  displayOrder: z.number().int().min(0).optional().default(0),
  provenance: provenanceEnum.optional().default("USER_PROVIDED"),
  verified: z.boolean().optional().default(true),
});

export const certificationInputSchema = z.object({
  name: z.string().trim().min(1, "Certification name is required").max(160),
  issuer: z.string().trim().min(1, "Issuer is required").max(160),
  issueDate: z.string().trim().max(40).optional().nullable(),
  expiryDate: z.string().trim().max(40).optional().nullable(),
  credentialId: z.string().trim().max(120).optional().nullable(),
  credentialUrl: optionalUrl,
  displayOrder: z.number().int().min(0).optional().default(0),
  provenance: provenanceEnum.optional().default("USER_PROVIDED"),
  verified: z.boolean().optional().default(true),
});

export const skillInputSchema = z.object({
  name: z.string().trim().min(1, "Skill name is required").max(80),
  category: z.enum(["TECHNICAL", "SOFT", "TOOL", "LANGUAGE"]).optional().default("TECHNICAL"),
  proficiency: z
    .enum(["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"])
    .optional()
    .nullable(),
  yearsOfExp: z.number().int().min(0).max(50).optional().nullable(),
  displayOrder: z.number().int().min(0).optional().default(0),
  provenance: provenanceEnum.optional().default("USER_PROVIDED"),
  verified: z.boolean().optional().default(true),
});

export const preferencesInputSchema = z.object({
  discoveryEnabled: z.boolean().optional().default(true),
  discoveryScope: z.enum(["WORLDWIDE", "SELECTED_COUNTRIES"]).optional().default("WORLDWIDE"),
  preferredTitles: z.array(z.string().trim().min(1).max(120)).max(15).optional().default([]),
  industries: z.array(z.string().trim().min(1).max(80)).max(15).optional().default([]),
  countries: z.array(z.string().trim().min(1).max(80)).max(30).optional().default([]),
  cities: z.array(z.string().trim().min(1).max(80)).max(30).optional().default([]),
  preferredLocations: z.array(z.string().trim().min(1).max(120)).max(15).optional().default([]),
  preferredWorkModes: z.array(workModeEnum).optional().default([]),
  preferredEmployment: z.array(employmentTypeEnum).optional().default([]),
  experienceMin: z.number().int().min(0).max(40).optional().nullable(),
  experienceMax: z.number().int().min(0).max(40).optional().nullable(),
  targetSalaryMin: z.number().int().min(0).max(10000000).optional().nullable(),
  targetSalaryMax: z.number().int().min(0).max(10000000).optional().nullable(),
  targetSalaryCurrency: z.string().trim().max(10).optional().default("USD"),
  requiredSkills: z.array(z.string().trim().min(1).max(60)).max(30).optional().default([]),
  preferredSkills: z.array(z.string().trim().min(1).max(60)).max(30).optional().default([]),
  preferredCompanies: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
  excludedCompanies: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
  excludedKeywords: z.array(z.string().trim().min(1).max(80)).max(30).optional().default([]),
  visaSponsorshipRequired: z.boolean().optional().default(false),
  openToRelocation: z.boolean().optional().default(false),
  graduationYear: z.number().int().min(1980).max(2035).optional().nullable(),
  workAuthorization: z.string().trim().max(160).optional().nullable(),
  noticePeriod: z.string().trim().max(80).optional().nullable(),
});
