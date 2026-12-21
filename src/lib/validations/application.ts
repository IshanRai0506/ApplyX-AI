import { z } from "zod";

export const applicationStatusEnum = z.enum([
  "DISCOVERED",
  "SAVED",
  "INTERESTED",
  "PREPARING",
  "READY_TO_APPLY",
  "AUTOFILLED",
  "AWAITING_SUBMISSION",
  "SUBMITTED",
  "ASSESSMENT",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
]);

export const applicationMethodEnum = z.enum([
  "EXTERNAL_LINK",
  "AUTOFILL_PACK",
  "GREENHOUSE_API",
  "LEVER_API",
  "WORKABLE_API",
  "MANUAL",
]);

export const createApplicationSchema = z.object({
  jobId: z.string().uuid().optional().nullable(),
  company: z.string().trim().min(1, "Company is required").max(160),
  jobTitle: z.string().trim().min(1, "Job title is required").max(160),
  applicationUrl: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https?:\/\/.+/.test(v), "Invalid application URL")
    .optional()
    .nullable(),
  status: applicationStatusEnum.optional().default("SAVED"),
  method: applicationMethodEnum.optional().default("AUTOFILL_PACK"),
  recruiterName: z.string().trim().max(120).optional().nullable(),
  recruiterEmail: z.string().trim().email().optional().nullable().or(z.literal("")),
  allowDuplicate: z.boolean().optional().default(false),
});

export const updateApplicationSchema = z.object({
  status: applicationStatusEnum.optional(),
  applicationUrl: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https?:\/\/.+/.test(v), "Invalid application URL")
    .optional()
    .nullable(),
  resumeVersionId: z.string().uuid().optional().nullable(),
  coverLetterId: z.string().uuid().optional().nullable(),
  recruiterName: z.string().trim().max(120).optional().nullable(),
  recruiterEmail: z.string().trim().email().optional().nullable().or(z.literal("")),
  interviewAt: z.string().datetime().optional().nullable(),
  userConfirmed: z.boolean().optional(),
  note: z.string().trim().max(2000).optional(),
});

export const oneClickPrepareSchema = z.object({
  jobId: z.string().uuid("Valid jobId is required"),
  resumeId: z.string().uuid().optional(),
  includeCoverLetter: z.boolean().optional().default(true),
  tailorResume: z.boolean().optional().default(true),
  templateId: z
    .enum(["ats-minimal", "professional", "modern-professional", "software-engineer", "graduate-fresher"])
    .optional()
    .default("ats-minimal"),
  questions: z.array(z.string().trim().min(3).max(300)).max(6).optional(),
  allowDuplicate: z.boolean().optional().default(false),
});

export const confirmSubmissionSchema = z.object({
  confirmed: z.literal(true, {
    errorMap: () => ({ message: "Explicit user confirmation is required before marking Submitted." }),
  }),
  externalRefId: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(1000).optional(),
});

export const applicationNoteSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Note content is required")
    .max(4000, "Note must be 4000 characters or fewer"),
});

export const createReminderSchema = z.object({
  applicationId: z.string().uuid("Invalid application ID").optional().nullable(),
  title: z.string().trim().min(1, "Reminder title is required").max(160),
  description: z.string().trim().max(500).optional().nullable(),
  dueAt: z.string().datetime({ message: "Valid due date/time is required" }),
});

export const updateReminderSchema = z.object({
  id: z.string().uuid("Invalid reminder ID"),
  completed: z.boolean(),
});
