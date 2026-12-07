# ApplyX AI Database Schema Documentation

## Overview
ApplyX AI uses PostgreSQL (hosted on Supabase) accessed via Prisma ORM with defense-in-depth Row-Level Security (RLS).

## Core Principles
1. **User Isolation**: Every user-owned table has a `userId` (`UUID`) column matching Supabase Auth `auth.uid()`.
2. **RLS + Application Scoping**: All Prisma queries run inside a user-scoped helper (`withUserDb`) that sets `request.jwt.claim.sub` in the transaction and filters by `userId`.
3. **Factuality Provenance**: Candidate data (`Education`, `Experience`, `Project`, `Certification`, `Skill`, `Profile.summary`) carries a `DataProvenance` enum (`USER_PROVIDED`, `PARSED_PENDING`, `AI_SUGGESTED`, `USER_APPROVED`) and `verified` flag.

## Tables (23 total)
- `profiles`: Master candidate profile, contact info, links, languages, achievements, onboarding status.
- `candidate_preferences`: Target job titles, locations, work modes, employment types, salary expectations.
- `educations`, `experiences`, `projects`, `certifications`, `skills`: Normalized candidate sections with ordering and provenance.
- `resumes`: Uploaded PDF/DOCX metadata, private storage path, extracted text, parse status, OCR flag.
- `resume_versions`: Tailored and template-formatted resume versions (`ats-minimal`, `modern-professional`, `software-engineer`, `graduate-fresher`).
- `jobs`: Public/official feed jobs (`isPublic = true`) and user-submitted/imported jobs (`userId` scoped).
- `job_analyses`: Structured Zod-validated extraction of job descriptions.
- `job_matches`: Explainable weighted compatibility scores and skill/experience gaps.
- `saved_jobs`: User bookmarks on jobs.
- `cover_letters`: Generated and edited cover letters.
- `generated_documents`: Exported PDF/DOCX/JSON artifacts metadata.
- `applications`: Full application lifecycle (`SAVED` -> `PREPARING` -> `READY_TO_APPLY` -> `AWAITING_SUBMISSION` -> `SUBMITTED` -> `INTERVIEW` -> `OFFER` / `REJECTED` / `WITHDRAWN`), with explicit `userConfirmed` and `submittedAt`.
- `application_notes`, `application_answers`, `application_events`, `reminders`: Supporting application workflow records.
- `interview_sessions`, `interview_questions`: AI interview prep sessions, frameworks, mock answers, and feedback.
- `ai_usage_logs`: Token/latency/status audit logs without sensitive resume content.
