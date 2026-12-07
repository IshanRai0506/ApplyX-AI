# ApplyX AI — Assisted Application Browser Extension

## Supported Portals
- Greenhouse (`boards.greenhouse.io`)
- Lever (`jobs.lever.co`)
- Ashby (`jobs.ashbyhq.com`)
- Workable (`apply.workable.com`)

## Safety & Privacy Guarantees
- **Human-in-the-Loop**: Never auto-submits any application. Highlights missing/file-upload fields and displays a review banner.
- **No Secrets**: Never stores `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, or portal passwords.
- **No Bypassing**: Never bypasses CAPTCHAs, authentication, or anti-bot protections.

## Loading in Chrome (Developer Mode)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.
3. In ApplyX AI (`/dashboard/one-click-apply`), click **Copy Extension Pack JSON**, open the supported ATS form, click the extension icon, paste the pack, and click **Fill Supported Fields**.
4. Review all fields, upload your tailored PDF/DOCX resume, submit on the portal, and return to ApplyX AI to confirm submission.
