import { z } from "zod";
import { employmentTypeEnum, workModeEnum } from "./profile";

export const createJobSchema = z.object({
  title: z.string().trim().min(2, "Job title is required").max(180),
  company: z.string().trim().min(1, "Company name is required").max(160),
  location: z.string().trim().max(160).optional().nullable(),
  workMode: workModeEnum.optional().nullable(),
  employmentType: employmentTypeEnum.optional().default("FULL_TIME"),
  experienceLevel: z.enum(["INTERN", "ENTRY", "MID", "SENIOR", "LEAD"]).optional().nullable(),
  salaryRange: z.string().trim().max(100).optional().nullable(),
  description: z.string().trim().min(20, "Job description must be at least 20 characters").max(25000),
  applicationUrl: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https?:\/\/.+/.test(v), "Must be a valid http(s) URL")
    .optional()
    .nullable(),
  skills: z.array(z.string().trim().min(1).max(60)).max(40).optional().default([]),
  deadlineAt: z.string().datetime().optional().nullable(),
});

const optionalBooleanParam = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .optional()
  .transform((v) =>
    v === true || v === "true" || v === "1"
      ? true
      : v === false || v === "false" || v === "0"
      ? false
      : undefined
  );

export const jobFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  company: z.string().trim().max(120).optional(),
  country: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  location: z.string().trim().max(120).optional(),
  source: z.string().trim().max(40).optional(),
  workMode: workModeEnum.optional(),
  remoteScope: z
    .enum(["WORLDWIDE", "INDIA_REMOTE", "COUNTRY_RESTRICTED", "REMOTE_UNKNOWN", "ONSITE_OR_HYBRID"])
    .optional(),
  employmentType: employmentTypeEnum.optional(),
  experienceLevel: z.string().trim().max(40).optional(),
  experienceBucket: z.enum(["INTERNSHIP", "FRESHER", "0_1", "1_2", "2_3", "3_5", "5_PLUS"]).optional(),
  category: z.string().trim().max(40).optional(),
  techOnly: optionalBooleanParam,
  saved: optionalBooleanParam,
  skill: z.string().trim().max(80).optional(),
  freshness: z.enum(["24h", "3d", "7d", "14d", "30d", "all"]).optional().default("all"),
  sort: z
    .enum(["newest", "best_match", "salary", "remote", "closing_soon", "deadline", "title"])
    .optional()
    .default("newest"),
  page: z.coerce.number().int().min(1).max(100).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(12),
});
