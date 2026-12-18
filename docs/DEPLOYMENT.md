# ApplyX AI — Local Development & Production Deployment Guide

## 1. Prerequisites
- Node.js 20+ (tested on v26.14.0)
- Supabase project (PostgreSQL + Auth + Storage)
- Google Gemini API key (free tier supported, default provider) or Groq API key (OpenAI is optional and not required)
- Upstash Redis database (optional in dev; recommended for production rate limiting)
- Vercel account for deployment

## 2. Environment Variables
Copy `.env.example` to `.env.local` and populate:
- `DATABASE_URL`: Supabase pooled connection string (`?pgbouncer=true`)
- `DIRECT_URL`: Supabase direct PostgreSQL connection string (for Prisma migrations)
- `NEXT_PUBLIC_SUPABASE_URL`: Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase anon public key
- `SUPABASE_SERVICE_ROLE_KEY`: Server-only service role key (used strictly for private storage signed URLs and account deletion)
- `GEMINI_API_KEY` & `GEMINI_MODEL`: Server-only Google Gemini API key and free-tier model (default: `gemini-3.1-flash-lite-preview`)
- `GROQ_API_KEY` & `GROQ_MODEL`: Optional server-only Groq API key and model (default: `llama-3.3-70b-versatile`)
- `OPENAI_API_KEY` & `OPENAI_MODEL`: Optional server-only OpenAI key (disabled unless explicitly configured)
- `AI_PROVIDER`: `auto` (default: `gemini -> groq -> openai`), `gemini`, `groq`, or `openai`
- `AI_DAILY_REQUEST_LIMIT` & `AI_DAILY_TOKEN_LIMIT`: Per-user daily quotas (defaults: `50` requests, `100000` tokens)
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`: Distributed rate limiting
- `NEXT_PUBLIC_APP_URL`: `http://localhost:3000` locally, or your production Vercel domain
- `GREENHOUSE_BOARDS`, `LEVER_BOARDS`, `ASHBY_BOARDS`, `WORKABLE_BOARDS`, `SMARTRECRUITERS_BOARDS`: Optional comma-separated ATS board identifiers. When omitted, Greenhouse, Lever, Ashby, and Workable use curated endpoint-verified defaults; setting an explicit list replaces defaults, and setting `""` disables that provider. SmartRecruiters has no curated defaults. Always verify board identifiers before configuring.

## 3. Database & RLS Setup
```bash
npm install
npx prisma generate
npx prisma db push
```
Then apply Row-Level Security policies and create the private `resumes` storage bucket by running `prisma/rls.sql` in the Supabase SQL Editor.

## 4. Supabase Auth & Google OAuth Setup
1. In Supabase Dashboard -> Authentication -> URL Configuration:
   - Set **Site URL** to `NEXT_PUBLIC_APP_URL`.
   - Add Redirect URL: `${NEXT_PUBLIC_APP_URL}/api/auth/callback`.
2. Enable **Email** provider with email confirmation enabled.
3. Enable **Google** provider using Google Cloud Console OAuth 2.0 Client ID and Secret, with Supabase's callback URL as the authorized redirect URI.

## 5. Local Development & Testing
```bash
npm run dev          # Start Next.js dev server
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint
npm run test         # Vitest unit & security tests
npm run test:e2e     # Playwright E2E tests
npm run build        # Production build
```

## 6. Vercel Deployment (Staging & Production)
1. Use a **separate staging Supabase project** and separate staging Upstash Redis instance so staging tests never touch production user data.
2. Push repository to GitHub (after review/approval).
3. Import project in Vercel (or create a Preview/Staging branch).
4. Add all environment variables from `.env.example` in Vercel Project Settings → Environment Variables (including a strong `CRON_SECRET` and `GEMINI_API_KEY` or `GROQ_API_KEY`).
5. Deploy (`postinstall` runs `prisma generate` automatically before `next build`).
6. Verify `/api/health` returns `200 OK` and authenticated `/api/ai/health` returns `{ ok: true }` for your configured AI provider.

## 7. Staging Smoke-Test Checklist
1. Register a new staging user, verify email, and log in (plus Google OAuth if configured).
2. Complete 6-step guided onboarding (`/onboarding`).
3. Upload a PDF/DOCX resume in `/dashboard/resumes`, review extracted fields, and approve into `/dashboard/profile`.
4. Trigger **Refresh Worldwide Jobs** in `/dashboard/jobs`, test filters & sorting (`Best Match`, `Salary`, `Remote First`).
5. Inspect explainable match scores in `/dashboard/matches` and JD analysis in `/dashboard/analyzer`.
6. Generate a tailored resume in `/dashboard/resume-builder`, compare Original vs. Tailored, and export PDF/DOCX.
7. Generate a cover letter (`/dashboard/cover-letters`) and application answer (`/dashboard/assistant`).
8. Prepare an application pack in `/dashboard/one-click-apply`, copy Extension Pack JSON, test `extension/` unpacked on a supported ATS portal (without submitting spam), and test confirmation flow.
9. Update status/notes/reminders in `/dashboard/tracker` and create an interview prep session in `/dashboard/interviews`.
10. Log out and verify `/dashboard` and `/api/profile` redirect/return `401`.
