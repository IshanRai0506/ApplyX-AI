# ApplyX-AI

AI-powered job search, resume optimization, worldwide job discovery, and One-Click Apply platform.

## Tech Stack
- **Frontend**: Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, Lucide Icons
- **Backend & Auth**: Next.js Route Handlers, Supabase Auth (Email + Google OAuth), Supabase SSR
- **Database & Storage**: Supabase PostgreSQL, Prisma ORM, PostgreSQL Row-Level Security (RLS), Private Supabase Storage (`resumes` bucket)
- **AI & Infrastructure**: Google Gemini API (structured Zod-validated outputs), Upstash Redis (rate limiting), Vercel Cron
- **Testing**: Vitest, Playwright

## Local Setup
1. **Install dependencies**:
   ```bash
   npm install
   npx prisma generate
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and fill in your Supabase, Gemini (`GEMINI_API_KEY`), Upstash, and `CRON_SECRET` values.
3. **Initialize database & RLS**:
   ```bash
   node --env-file=.env.local -e "require('child_process').execSync('npx prisma db push', { stdio: 'inherit' })"
   node --env-file=.env.local -e "require('child_process').execSync('npx prisma db execute --file prisma/rls.sql --schema prisma/schema.prisma', { stdio: 'inherit' })"
   ```
4. **Run development server**:
   ```bash
   npm run dev
   ```

## Scripts
- `npm run typecheck` — Strict TypeScript check
- `npm run lint` — ESLint
- `npm run test` — Vitest unit & security suite
- `npm run test:e2e` — Playwright E2E suite
- `npm run build` — Production build

## Documentation
- [Production Readiness Report](docs/PRODUCTION_READINESS.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [Chrome Extension Setup](extension/README.md)
