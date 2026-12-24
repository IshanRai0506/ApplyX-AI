# ApplyX AI — Universal Job Discovery Sources Matrix

> **Honesty Principle:** ApplyX AI only implements official APIs, public RSS/JSON feeds, and official public ATS endpoints. Sources without permitted automated access are **strictly NOT scraped** and are never claimed as active integrations.

---

## 1. Implemented Providers (12 Total)

| Provider ID | Category | Integration Type | Credentials | India Focus | Production Status (2026-12-24) |
|---|---|---|---|---|---|
| `GREENHOUSE` | ATS | Public ATS Endpoint | None (optional `GREENHOUSE_BOARDS`) | **High** (78% yield) | Active — 69 jobs (54 India-eligible) |
| `LEVER` | ATS | Public ATS Endpoint | None (optional `LEVER_BOARDS`) | **High** (89% yield) | Active — 35 jobs (31 India-eligible) |
| `WORKABLE` | ATS | Public ATS Endpoint | None (optional `WORKABLE_BOARDS`) | **High** (67% yield) | Active — 46 jobs (31 India-eligible) |
| `ASHBY` | ATS | Public ATS Endpoint | None (optional `ASHBY_BOARDS`) | **High** (43% yield) | Active — 37 jobs (16 India-eligible) |
| `SMARTRECRUITERS` | ATS | Public ATS Endpoint | Optional `SMARTRECRUITERS_BOARDS` | Medium | Implemented (`UNCONFIGURED` until boards set) |
| `REMOTIVE` | Remote Board | Official Public API | None | Medium (35% yield) | Active — 17 jobs (6 India-eligible) |
| `REMOTEOK` | Remote Board | Official Public API | None | Low (7% yield) | Active — 446 jobs (30 India-eligible) |
| `ARBEITNOW` | EU/Global Board | Official Public API | None | Low (0% yield) | Active — 744 jobs (0 India-eligible) |
| `HIMALAYAS` | Remote Board | Official Public API | None | Medium | **Newly Implemented** (ready for next run) |
| `JOBICY` | Remote Board | Official Public API | None | Medium | **Newly Implemented** (ready for next run) |
| `WEWORKREMOTELY` | Remote Board | Public RSS Feed | None | Medium | **Newly Implemented** (ready for next run) |
| `ADZUNA_INDIA` | India Aggregator | Partner/Official API | `ADZUNA_APP_ID` + `ADZUNA_APP_KEY` | **High** | **Newly Implemented** (`UNCONFIGURED` until keys set) |

---

## 2. Investigated Sources Requiring Credentials / Not Automated

| Source | Classification | Why Not Directly Scraped / Recommended Path |
|---|---|---|
| **LinkedIn** | Partner API / Prohibited Scraping | Automated scraping violates LinkedIn ToS and relies on anti-bot / auth gates. **Alternative:** Discover the same vacancies directly via company Greenhouse/Lever/Ashby/Workable career pages. |
| **Indeed** | Partner API Required | Public scraping is blocked by anti-bot controls; requires official Publisher / Partner API agreement. |
| **Naukri** | Unsupported / Prohibited Scraping | No open public API; protected by ToS and bot controls. |
| **Internshala** | Unsupported / Prohibited Scraping | No official public API; India internship coverage is best expanded via curated company ATS boards + Adzuna India API. |
| **Wellfound (AngelList)** | Unsupported / Prohibited Scraping | No open public API for bulk job discovery. |
| **Foundit (Monster India)** | Unsupported / Prohibited Scraping | No open public API. |
| **Glassdoor** | Unsupported / Prohibited Scraping | Protected by anti-bot / ToS restrictions. |
| **Cutshort / Hirist / Instahyre / TimesJobs / Freshersworld** | Unsupported / Prohibited Scraping | No open public APIs; avoid brittle unauthorized scraping. |
| **Google Jobs / Bing Search** | Partner API Required | Direct SERP scraping violates ToS. Use official Google Custom Search JSON API / authorized Bing/SerpAPI provider if search-indexed career-page discovery is funded later. |
| **Additional ATS (`Teamtailor`, `Breezy`, `Recruitee`, `Rippling`)** | Future Public ATS Candidates | Official public board APIs can be added incrementally once India-hiring company slugs are verified HTTP 200. |

---

## 3. Recommended High-ROI Next Steps to Multiply India-Eligible Jobs

1. **Add free `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`** in Vercel Production — activates the already-built `ADZUNA_INDIA` adapter immediately for Indian fresher/intern/software roles.
2. **Expand verified India-hiring ATS board slugs** (`GREENHOUSE_BOARDS`, `LEVER_BOARDS`, `ASHBY_BOARDS`, `WORKABLE_BOARDS`, `SMARTRECRUITERS_BOARDS`) — currently ATS boards deliver **43%–89% India-eligible yield** with only 11 curated boards!
3. **Commit & deploy the 4 new adapters** (`HIMALAYAS`, `JOBICY`, `WEWORKREMOTELY`, `ADZUNA_INDIA`) once reviewed — `next` daily cron (`0 6 * * *`) will automatically ingest and deduplicate them with zero extra infrastructure cost.
