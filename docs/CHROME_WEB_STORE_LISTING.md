# ApplyX AI Chrome Extension — Chrome Web Store Listing & Release Guide

> **Status:** Ready for submission review — **not yet published**. No Chrome Web Store URL exists yet; do not add a Store URL to the website until approved in the Chrome Web Store Developer Dashboard.
>
> **Current Version:** `0.3.0` (Manifest V3)
> **Production Origin:** `https://apply-x-ai.vercel.app`

---

## 1. Store Listing Copy

- **Extension Name:** `ApplyX AI — Assisted Application Copilot`
- **Short Description (119 / 132 chars — matches `manifest.json`):**
  `Assist with filling Greenhouse, Lever, Ashby, and Workable job forms from your ApplyX AI account. Never auto-submits.`
- **Category:** Productivity → Workflow & Planning
- **Language:** English
- **Support URL:** `https://apply-x-ai.vercel.app/contact`
- **Privacy Policy URL:** `https://apply-x-ai.vercel.app/privacy`
- **Homepage URL:** `https://apply-x-ai.vercel.app`

### Promotional Copy (Small Promo Tile / Summary)
> Stop re-typing the same contact details and links on every job application. ApplyX AI fills supported ATS forms in one click, keeps already-typed answers intact, highlights missing required fields, and always leaves final submission in your hands.

### Detailed Description
ApplyX AI — Assisted Application Copilot connects securely to your ApplyX AI account (`https://apply-x-ai.vercel.app`) to help you complete job applications faster on supported Applicant Tracking Systems while keeping you in full control.

**Key Features**
- **One-Click Assisted Fill:** Pre-fills verified contact details, links (LinkedIn, GitHub, portfolio), cover letters, and prepared application answers from your ApplyX AI Application Packs.
- **Supported ATS Platforms:**
  - Greenhouse (`boards.greenhouse.io` and `job-boards.greenhouse.io`)
  - Lever (`jobs.lever.co`)
  - Ashby (`jobs.ashbyhq.com`)
  - Workable (`apply.workable.com`)
- **Four-Category Result Summary:** After every run, both the popup and an isolated Shadow DOM in-page banner clearly report:
  1. **Newly filled** — fields populated during the current run.
  2. **Already filled** — existing values preserved untouched (repeat-safe).
  3. **Missing required** — required fields still empty (including resume uploads).
  4. **Needs review** — fields that need manual verification or selection.
- **Smart Safety Protections:** Skips password, hidden, and CAPTCHA/reCAPTCHA/Turnstile fields; never attaches local files silently; never overwrites values you already typed.
- **Human-in-the-Loop Guarantee:** Never submits applications automatically. You always review every field, attach your resume PDF/DOCX manually, and click Submit yourself.

**How It Works**
1. Sign in to your ApplyX AI account at `https://apply-x-ai.vercel.app`.
2. Prepare an Application Pack in **Dashboard → One-Click Apply**.
3. Open a supported Greenhouse, Lever, Ashby, or Workable job application page.
4. Click the ApplyX AI icon, select your pack and reference resume, and click **Autofill Application**.
5. Review the four-category summary, attach your resume file manually if highlighted, and submit when ready.

---

## 2. Single-Purpose Statement & Permission Justifications

- **Single Purpose:** Assist ApplyX AI users in filling job application forms on supported ATS websites using their own prepared application packs, without auto-submitting.
- **`activeTab`:** Reads the active tab's URL and interacts with supported ATS form fields only when the user opens the popup and clicks **Autofill Application**.
- **Unused Permissions Removed:** The previously declared `"storage"` permission was removed in this final pre-submission pass because no extension script calls `chrome.storage`.
- **Host Permissions:**
  - `https://apply-x-ai.vercel.app/*` — Fetches the user's prepared application packs and records autofill summary counts (`applicationId`, `filledCount`, `missingCount`, `portal`) via authenticated HTTPS session cookies (`GET`/`POST /api/extension/packs`).
  - `https://boards.greenhouse.io/*`, `https://job-boards.greenhouse.io/*`, `https://jobs.lever.co/*`, `https://jobs.ashbyhq.com/*`, `https://apply.workable.com/*` — Injects the human-in-the-loop content script only on supported ATS application portals.

---

## 3. Chrome Web Store Privacy Tab Disclosures

Declare accurately under **Privacy practices → Data usage** (do **not** select "no data collected"):

- **Personally identifiable information:** *Yes — fetched from the user's own authenticated ApplyX AI account* (name, email, phone, location, LinkedIn/GitHub/portfolio URLs) solely to populate forms requested by the user.
- **Website content:** *Yes — read locally on supported ATS pages* (form field attributes `name`, `id`, `label`, `placeholder`, `type`, `required`, and whether a text input is already non-empty, plus page title/URL) to map fields and preserve existing values. Password values, hidden inputs, CAPTCHA fields, and file contents are explicitly skipped.
- **User activity / telemetry:** Only autofill completion metadata (`applicationId`, `filledCount`, `missingCount`, `portal`) is sent to `POST /api/extension/packs` to update the user's own application tracker.
- **Remote code:** *No — all executable code is packaged locally.*
- **Selling / Advertising / Third-party transfer:** *No.* Certified compliant with Chrome Web Store Limited Use requirements.
- **Sensitive credentials:** *Never accessed or stored* (no passwords, payment data, API keys, or permanent tokens).

---

## 4. Store Visual Assets

| Asset | Spec | Location |
|---|---|---|
| **Store Icon** | `128×128` PNG | `extension/icons/icon128.png` |
| **Toolbar Icons** | `16×16`, `48×48` PNG | `extension/icons/icon16.png`, `extension/icons/icon48.png` |
| **Screenshot 1** | `1280×800` PNG — Redesigned popup | `docs/store-assets/01-popup-connected.png` |
| **Screenshot 2** | `1280×800` PNG — Autofill complete on ATS | `docs/store-assets/02-autofill-complete.png` |
| **Screenshot 3** | `1280×800` PNG — Four-category review banner | `docs/store-assets/03-four-category-summary.png` |
| **Screenshot 4** | `1280×800` PNG — Supported ATS platforms | `docs/store-assets/04-supported-ats.png` |

---

## 5. Installation & Account Connection

### Unpacked (Testing / QA)
1. Download or unzip `applyx-extension-v0.3.0.zip`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Pin **ApplyX AI — Assisted Application Copilot** to the Chrome toolbar.

### Dashboard Page (`/dashboard/extension`)
Implemented at `src/app/dashboard/extension/page.tsx` (linked under **Workspace → Chrome Extension** in the dashboard sidebar) with:
- Pending-publication Chrome Web Store panel (no fake URL).
- Static ZIP download button (`/downloads/applyx-extension-v0.3.0.zip`).
- Three strictly distinct status checks (**Extension Installed**, **ApplyX Account**, **Ready to Autofill**) with accurate last-checked timestamp.
- First-time install and v0.3.0 update guides, supported ATS cards, security summary, and troubleshooting accordion.
