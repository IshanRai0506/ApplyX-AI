# Job Discovery Scaling & Dependency Upgrade Plan

> **Status:** Prepared locally — **no migrations have been applied to production**, and no breaking major dependency upgrades were performed.

---

## 1. Eliminating the 150-Job In-Memory Candidate Window

### Root Cause
In `src/app/api/jobs/route.ts`, requests specifying any of `category`, `experienceBucket`, `remoteScope`, `techOnly`, `country=india`, or `sort=best_match` fetch `take: 150` rows ordered by `createdAt DESC` and filter/sort in JavaScript. When more than 150 active jobs exist (production currently has ~1,007+), older matching rows are silently excluded (flagged by `pagination.isCandidateWindowLimited = true`).

### Prepared Solution (Non-Destructive, 3-Step Rollout)
1. **Additive SQL Migration:** [`prisma/migrations/20261224_job_discovery_filter_indexes/migration.sql`](../prisma/migrations/20261224_job_discovery_filter_indexes/migration.sql)
   - Adds 5 columns with safe defaults (`remoteScope`, `jobCategory`, `isTechRole`, `indiaEligibilityTier`, `experienceBuckets`).
   - Creates 4 composite B-Tree indexes and 1 GIN index on `experienceBuckets`.
   - Zero destructive changes; safe to apply while the current app code continues running.
2. **Shared Deterministic Metadata Helper:** `computeJobFilterMetadata()` in [`src/lib/jobs/location-and-category.ts`](../src/lib/jobs/location-and-category.ts)
   - Produces the exact same classification as the current in-memory filters (verified by unit tests in `tests/unit/job-filter-metadata.test.ts`).
3. **Cutover Sequence (after applying the migration):**
   - Step A: Apply `migration.sql` to staging first, then production.
   - Step B: Add the 5 fields to `model Job` in `prisma/schema.prisma`, regenerate Prisma Client, and backfill existing rows in keyset batches using `computeJobFilterMetadata()`.
   - Step C: Write the 5 computed fields on every job create/update in `src/app/api/jobs/route.ts` and `src/services/discovery/engine.ts`.
   - Step D: Replace `needsInMemoryFilter` + `take: 150` in `GET /api/jobs` with native Prisma `where` predicates (`remoteScope`, `jobCategory`, `isTechRole`, `experienceBuckets: { has: bucket }`) and SQL `orderBy: [{ indiaEligibilityTier: "asc" }, { postedAt: "desc" }, { id: "asc" }]` with true DB `skip`/`take` pagination.

---

## 2. Production Dependency Vulnerability Analysis (`npm audit --omit=dev`)

**Summary:** `0 critical`, `6 high`, `1 moderate` (`7` total entries across 3 upgrade chains).

| Package | Severity | Path | Advisory | Safe Fix |
|---|---|---|---|---|
| `postcss` (`<=8.5.22`) | High | `next` → `postcss` | GHSA-6g55-p6wh-862q / GHSA-r28c-9q8g-f849 (CSS `sourceMappingURL` path traversal) & GHSA-qx2v-qp2m-jg93 (XSS on CSS stringify) | **Major:** `next@16.x` (no semver-minor fix inside Next 15.x). Low runtime risk because ApplyX does not compile untrusted user CSS at runtime. |
| `next` (`15.x`) | Moderate | direct | Transitive via `postcss` above | **Major:** Upgrade to `next@16.x` in a dedicated branch after verifying App Router, React 19, Middleware, `eslint-config-next`, and Vercel compatibility. |
| `zod` (`<4.6.6`) | High | direct | GHSA-mrhx-c7xc-m3w5 (memory exhaustion on oversized constrained collections) | **Major:** Upgrade to `zod@4.x` after auditing `.flatten()`, `.issues`, `z.coerce`, and `@hookform/resolvers` compatibility. Mitigated today by strict request size limits and rate limiting. |
| `deepmerge-ts` (`<8.0.0`), `effect` (`<=3.22.0`), `@prisma/config`, `prisma` | High | `prisma` CLI (build/dev-time) → `@prisma/config` | GHSA-ggr8-5vv4-36mx (stack exhaustion), GHSA-7589-6fvf-x4pw (ReDoS in `Schema.TemplateLiteral`) | CLI/config-time only (`@prisma/client` runtime does not execute untrusted user schemas through `@prisma/config`). Evaluate Prisma 7+ in a dedicated branch with full PostgreSQL + PgBouncer integration testing. |

### Compatibility Plan (Separate Branch Recommended)
1. **Zod 3 → 4:** Update `zod` and verify all `src/lib/validations/*.ts` schemas, `error.flatten()` usages, and `tests/unit/ai-validation.test.ts` + full Vitest suite.
2. **Next.js 15 → 16:** Migrate `next lint` to ESLint CLI (`npx @next/codemod@canary next-lint-to-eslint-cli .`), upgrade `next` + `eslint-config-next`, verify `middleware.ts`, headers, `npm run build`, and Playwright smoke tests.
3. **Prisma 6 → 7:** Test schema generation, `withUserDb` / `withUserDbFenced` transactions, and all 9 discovery-lock integration tests on local Docker PostgreSQL + PgBouncer before touching staging/production.
