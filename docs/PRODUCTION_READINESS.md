# ApplyX AI — Production Readiness Checklist

## 1. Environment Variables Required in Production (Vercel)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Yes | Canonical HTTPS origin (`https://apply-x-ai.vercel.app`) for auth & OAuth redirects |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anonymous public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only Supabase admin key for Storage signed URLs & admin ops |
| `DATABASE_URL` | Yes | PostgreSQL pooled connection string (`?pgbouncer=true&connection_limit=1` on serverless) |
| `DIRECT_URL` | Yes | Direct PostgreSQL connection string for Prisma migrations |
| `GEMINI_API_KEY` | Recommended | Free-tier / primary structured AI provider (`gemini-3.1-flash-lite-preview`) |
| `GROQ_API_KEY` | Recommended | Fast backup structured AI provider (`llama-3.3-70b-versatile`) |
| `OPENAI_API_KEY` | Optional | Optional fallback structured AI provider (`gpt-4o-mini`) |
| `AI_PROVIDER` | Optional | `auto` (default), `gemini`, `groq`, or `openai` |
| `CRON_SECRET` | Yes | Bearer secret protecting `/api/cron/discover-jobs` |

> **Fallback behavior:** If no external AI provider key succeeds or quota is exhausted, `/api/ai/answers`, `/api/ai/cover-letter`, `/api/interviews`, `/api/interviews/feedback`, and `/api/jobs/analyze` return profile-grounded deterministic outputs with `isFallback: true` and `provider: "deterministic"` without fabricating facts.

## 2. Database, RLS & Storage Readiness

- Run `npx prisma migrate deploy` against the target database before promoting traffic.
- Apply `prisma/rls.sql` on fresh Supabase projects so row-level security isolates `profiles`, `resumes`, `applications`, `interview_sessions`, `cover_letters`, and `ai_usage_logs` per `auth.uid()`.
- Ensure the private `resumes` Supabase Storage bucket exists and allows owner-only access.

## 3. Security & Human-in-the-Loop Guarantees

- All protected `/dashboard` and `/onboarding` routes redirect unauthenticated requests to `/login?next=<encoded-path>` while skipping unnecessary `getUser()` calls on static marketing routes.
- Extension adapters (`GREENHOUSE`, `LEVER`, `ASHBY`, `WORKABLE`) never touch password, hidden, or CAPTCHA/Turnstile inputs and never auto-submit forms.
- One-Click Apply separates `READY_TO_APPLY`, `AWAITING_SUBMISSION` ("Opened Application Portal"), and `SUBMITTED` (explicit user confirmation).

## 4. Verification Gates Before Deploy

1. `npm run typecheck` — 0 TypeScript errors
2. `npm run lint` — 0 ESLint warnings/errors
3. `npm run test` — all unit & security suites pass (note any skipped integration tests requiring live test credentials)
4. `npm run build` — production Next.js build succeeds cleanly
