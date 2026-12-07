# ApplyX AI — Future Chrome Extension Architecture

## Design Principles
1. **Zero Privileged Secrets in Extension**: The extension only authenticates using user-scoped Supabase session tokens or short-lived OAuth PKCE tokens—never `SUPABASE_SERVICE_ROLE_KEY` or `OPENAI_API_KEY`.
2. **Shared Backend APIs**: The extension consumes the same Next.js Route Handlers (`/api/profile`, `/api/one-click-apply/prepare`, `/api/applications/[id]/confirm`, `/api/resumes/[id]`).
3. **Human-in-the-Loop**: The extension may detect supported ATS forms (`GREENHOUSE`, `LEVER`, `WORKABLE`) via `detectAtsPlatform()`, pre-fill verified candidate fields and prepared answers, and highlight missing fields—but **never** auto-clicks final submission or bypasses CAPTCHAs/authentication.
4. **Sync**: After the user manually submits on the external ATS page, the extension calls `POST /api/applications/[id]/confirm` with `confirmed: true` to record `SUBMITTED` status honestly.
