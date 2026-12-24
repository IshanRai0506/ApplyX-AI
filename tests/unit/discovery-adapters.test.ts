import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { remotiveAdapter } from "@/services/discovery/adapters/remotive";
import { arbeitnowAdapter } from "@/services/discovery/adapters/arbeitnow";
import { remoteOkAdapter } from "@/services/discovery/adapters/remoteok";
import {
  ashbyAdapter,
  greenhouseAdapter,
  leverAdapter,
  smartRecruitersAdapter,
  workableAdapter,
} from "@/services/discovery/adapters/ats-public";
import { classifyJobLocation } from "@/lib/jobs/location-and-category";

const ENV_KEYS = [
  "GREENHOUSE_BOARDS",
  "LEVER_BOARDS",
  "ASHBY_BOARDS",
  "WORKABLE_BOARDS",
  "SMARTRECRUITERS_BOARDS",
] as const;

let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

function abortablePendingFetch() {
  return vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      })
  );
}

describe("Suite 1: remotiveAdapter", () => {
  it("normalizes multiple valid listings, tags, salary variants, locations, and filters unsafe URLs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            jobs: [
              {
                id: 101,
                url: "https://remotive.com/remote-jobs/software-dev/sde1-101",
                title: "SDE-1 Backend",
                company_name: "Acme Global",
                job_type: "full_time",
                publication_date: "2026-12-15T10:00:00Z",
                candidate_required_location: "Remote, India",
                salary: "$80k - $120k",
                description: "<script>bad()</script><p>Build APIs &amp; services</p>",
                tags: ["TypeScript", "Node.js"],
              },
              {
                id: 102,
                url: "https://remotive.com/remote-jobs/qa-102",
                title: "QA Contractor",
                company_name: "Hourly Co",
                job_type: "contract",
                publication_date: "2026-12-14T10:00:00Z",
                candidate_required_location: "Remote, Worldwide",
                salary: "$45/hr",
                description: "<p>Automated testing</p>",
                tags: ["Playwright"],
              },
              {
                id: 103,
                url: "https://remotive.com/remote-jobs/dev-103",
                title: "Frontend Developer",
                company_name: "Mystery Remote",
                job_type: "full_time",
                publication_date: "not-a-date",
                candidate_required_location: "Remote",
                salary: "Competitive + Equity",
                description: "<p>React UI</p>",
                tags: [],
              },
              {
                id: 104,
                url: "javascript:alert(1)",
                title: "Unsafe Link Role",
                company_name: "Bad Co",
                job_type: "full_time",
                publication_date: "2026-12-14T10:00:00Z",
                candidate_required_location: "Worldwide",
                salary: "",
                description: "ignored",
              },
              {
                id: 105,
                url: "not-a-url",
                title: "Invalid URL Role",
                company_name: "Bad Co",
                job_type: "full_time",
                publication_date: "2026-12-14T10:00:00Z",
                candidate_required_location: "Worldwide",
                salary: "",
                description: "ignored",
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const res = await remotiveAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    expect(res.jobs).toHaveLength(3);

    const [j1, j2, j3] = res.jobs;
    expect(j1).toMatchObject({
      source: "REMOTIVE",
      sourceId: "101",
      company: "Acme Global",
      title: "SDE-1 Backend",
      country: "India",
      workMode: "REMOTE",
      salaryMin: 80000,
      salaryMax: 120000,
      currency: "USD",
      skills: ["TypeScript", "Node.js"],
      applicationUrl: "https://remotive.com/remote-jobs/software-dev/sde1-101",
      experienceLevel: "ENTRY",
    });
    expect(j1?.description).toBe("Build APIs & services");
    expect(classifyJobLocation(j1?.location, true).remoteScope).toBe("INDIA_REMOTE");

    // Hourly salary does not populate annual salaryMin/salaryMax
    expect(j2?.salaryRange).toBe("$45/hr");
    expect(j2?.salaryMin).toBeNull();
    expect(j2?.salaryMax).toBeNull();
    expect(j2?.currency).toBe("USD");
    expect(classifyJobLocation(j2?.location, true).remoteScope).toBe("WORLDWIDE");

    // Malformed/non-numeric salary & ambiguous Remote never assume USD or WORLDWIDE
    expect(j3?.salaryRange).toBe("Competitive + Equity");
    expect(j3?.salaryMin).toBeNull();
    expect(j3?.currency).toBeNull();
    expect(j3?.postedAt).toBeNull();
    expect(classifyJobLocation(j3?.location, true).remoteScope).toBe("REMOTE_UNKNOWN");

    // Legacy fetchJobs() returns listings on success
    const legacy = await remotiveAdapter.fetchJobs();
    expect(legacy).toHaveLength(3);
  });

  it("handles empty, missing/malformed arrays, invalid JSON, HTTP 404, 429/503 recovery, exhaustion, and timeout", async () => {
    // Empty
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ jobs: [] }), { status: 200 })));
    expect(await remotiveAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    // Non-array jobs field
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ jobs: "bad" }), { status: 200 })));
    expect(await remotiveAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    // Invalid JSON -> ERROR and legacy throws
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{bad-json", { status: 200 })));
    const badJson = await remotiveAdapter.fetchJobsWithMeta!();
    expect(badJson.status).toBe("ERROR");
    await expect(remotiveAdapter.fetchJobs()).rejects.toThrow("Remotive");

    // HTTP 404 -> no retry
    const fetch404 = vi.fn(async () => new Response("Not Found", { status: 404 }));
    vi.stubGlobal("fetch", fetch404);
    const res404 = await remotiveAdapter.fetchJobsWithMeta!();
    expect(res404.status).toBe("ERROR");
    expect(fetch404).toHaveBeenCalledTimes(1);

    // HTTP 429 with Retry-After: 0 -> recovers
    const fetch429 = vi
      .fn()
      .mockResolvedValueOnce(new Response("Slow down", { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch429);
    expect((await remotiveAdapter.fetchJobsWithMeta!()).status).toBe("OK");
    expect(fetch429).toHaveBeenCalledTimes(2);

    // HTTP 503 retry recovery
    const fetch503 = vi
      .fn()
      .mockResolvedValueOnce(new Response("Busy", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch503);
    expect((await remotiveAdapter.fetchJobsWithMeta!()).status).toBe("OK");
    expect(fetch503).toHaveBeenCalledTimes(2);

    // Retry exhaustion on network failure
    const fetchNet = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    vi.stubGlobal("fetch", fetchNet);
    const netRes = await remotiveAdapter.fetchJobsWithMeta!();
    expect(netRes.status).toBe("ERROR");
    expect(fetchNet).toHaveBeenCalledTimes(2);

    // Timeout via fake timers
    vi.useFakeTimers();
    vi.stubGlobal("fetch", abortablePendingFetch());
    const promise = remotiveAdapter.fetchJobsWithMeta!();
    await vi.advanceTimersByTimeAsync(17_000);
    const timeoutRes = await promise;
    expect(timeoutRes.status).toBe("ERROR");
    expect(timeoutRes.error).toContain("timed out");
  });
});

describe("Suite 2: arbeitnowAdapter", () => {
  it("normalizes listings, epochs, India/country locations, caps at 40, and never assumes EUR", async () => {
    const fortyTwoJobs = Array.from({ length: 42 }, (_, idx) => ({
      slug: `job-${idx + 1}`,
      company_name: idx === 0 ? "India Tech" : "EU Tech",
      title: idx === 0 ? "Graduate Engineer Trainee" : `Software Engineer ${idx + 1}`,
      description: `<style>.a{}</style><p>Role ${idx + 1} description</p>`,
      remote: idx % 2 === 0,
      url:
        idx === 40
          ? "javascript:alert(1)"
          : `https://arbeitnow.com/jobs/job-${idx + 1}`,
      tags: ["Go", "Docker"],
      job_types: ["full-time"],
      location:
        idx === 0
          ? "Bengaluru, India"
          : idx === 1
          ? "Berlin, Germany"
          : "Remote, US Only",
      created_at: idx === 0 ? 1700000000 : -999999999999999,
    }));

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ data: fortyTwoJobs }), { status: 200 }))
    );

    const res = await arbeitnowAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    // Sliced to 40 before filter; all first 40 have valid URLs
    expect(res.jobs).toHaveLength(40);

    const first = res.jobs[0]!;
    expect(first).toMatchObject({
      source: "ARBEITNOW",
      sourceId: "job-1",
      company: "India Tech",
      city: "Bengaluru",
      country: "India",
      workMode: "REMOTE",
      currency: null,
      salaryMin: null,
      salaryMax: null,
      skills: ["Go", "Docker"],
      experienceLevel: "ENTRY",
    });
    expect(first.postedAt).toBeInstanceOf(Date);
    expect(first.description).toBe("Role 1 description");

    const second = res.jobs[1]!;
    expect(second.workMode).toBe("ONSITE");
    expect(second.country).toBe("Germany");
    expect(second.currency).toBeNull();
    expect(second.postedAt).toBeNull();

    const third = res.jobs[2]!;
    expect(classifyJobLocation(third.location, true).remoteScope).toBe("COUNTRY_RESTRICTED");

    const legacy = await arbeitnowAdapter.fetchJobs();
    expect(legacy).toHaveLength(40);
  });

  it("handles empty, unexpected shape, invalid JSON, 404, 503 recovery, exhaustion, and timeout", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })));
    expect(await arbeitnowAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 })));
    expect(await arbeitnowAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    vi.stubGlobal("fetch", vi.fn(async () => new Response("not-json", { status: 200 })));
    expect((await arbeitnowAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(arbeitnowAdapter.fetchJobs()).rejects.toThrow("Arbeitnow");

    const fetch404 = vi.fn(async () => new Response("Missing", { status: 404 }));
    vi.stubGlobal("fetch", fetch404);
    expect((await arbeitnowAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    expect(fetch404).toHaveBeenCalledTimes(1);

    const fetch503 = vi
      .fn()
      .mockResolvedValueOnce(new Response("Err", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch503);
    expect((await arbeitnowAdapter.fetchJobsWithMeta!()).status).toBe("OK");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Down", { status: 503 }))
    );
    expect((await arbeitnowAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");

    vi.useFakeTimers();
    vi.stubGlobal("fetch", abortablePendingFetch());
    const promise = arbeitnowAdapter.fetchJobsWithMeta!();
    await vi.advanceTimersByTimeAsync(17_000);
    expect((await promise).status).toBe("ERROR");
  });
});

describe("Suite 3: remoteOkAdapter", () => {
  it("skips legal-notice header item, caps at 40, parses salaries, validates URLs, and classifies locations", async () => {
    const payload = [
      { legal: "RemoteOK API Terms of Service" }, // Header object with no id/position/company
      {
        id: "ok-1",
        position: "Associate Software Engineer",
        company: "CloudScale",
        location: "Remote, Worldwide",
        tags: ["Python", "AWS"],
        description: "<p>Build distributed workers</p>",
        date: "2026-12-16T00:00:00Z",
        apply_url: "https://boards.greenhouse.io/cloudscale/jobs/1",
        url: "https://remoteok.com/remote-jobs/1",
        salary_min: 70000,
        salary_max: 95000,
      },
      {
        id: "ok-2",
        position: "Junior Data Engineer",
        company: "IndiaRemoteCo",
        location: "Remote, India",
        description: "<p>SQL & Spark</p>",
        url: "https://remoteok.com/remote-jobs/2",
      },
      {
        id: "ok-3",
        position: "Ambiguous Remote Dev",
        company: "AnyCo",
        location: "Remote",
        apply_url: "ftp://bad-scheme.example.com/1",
        url: "https://remoteok.com/remote-jobs/3",
      },
      {
        id: "ok-4",
        position: "Completely Bad URL",
        company: "BadUrlCo",
        apply_url: "javascript:alert(1)",
        url: "not-a-valid-url",
      },
      ...Array.from({ length: 45 }, (_, i) => ({
        id: `extra-${i}`,
        position: `Engineer ${i}`,
        company: `Co ${i}`,
        url: `https://remoteok.com/remote-jobs/extra-${i}`,
      })),
    ];

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));

    const res = await remoteOkAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    // 40 valid items sliced (ok-4 skipped for unsafe/invalid URL -> 39 jobs)
    expect(res.jobs.length).toBeLessThanOrEqual(40);
    expect(res.jobs.some((j) => j.sourceId === "ok-4")).toBe(false);

    const [j1, j2, j3] = res.jobs;
    expect(j1).toMatchObject({
      source: "REMOTEOK",
      sourceId: "ok-1",
      atsPlatform: "GREENHOUSE",
      salaryMin: 70000,
      salaryMax: 95000,
      currency: "USD",
      applicationUrl: "https://boards.greenhouse.io/cloudscale/jobs/1",
    });
    expect(classifyJobLocation(j1?.location, true).remoteScope).toBe("WORLDWIDE");

    // Missing salary does not assume USD
    expect(j2?.currency).toBeNull();
    expect(j2?.salaryMin).toBeNull();
    expect(j2?.applicationUrl).toBe("https://remoteok.com/remote-jobs/2");
    expect(classifyJobLocation(j2?.location, true).remoteScope).toBe("INDIA_REMOTE");

    // Falls back to safe url when apply_url is unsafe scheme; ambiguous Remote -> REMOTE_UNKNOWN
    expect(j3?.applicationUrl).toBe("https://remoteok.com/remote-jobs/3");
    expect(classifyJobLocation(j3?.location, true).remoteScope).toBe("REMOTE_UNKNOWN");

    expect((await remoteOkAdapter.fetchJobs()).length).toBe(res.jobs.length);
  });

  it("handles empty, non-array payload, invalid JSON, 500, 429 recovery, exhaustion, and timeout", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })));
    expect(await remoteOkAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "object" }), { status: 200 })));
    expect(await remoteOkAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad-json", { status: 200 })));
    expect((await remoteOkAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(remoteOkAdapter.fetchJobs()).rejects.toThrow("RemoteOK");

    const fetch429 = vi
      .fn()
      .mockResolvedValueOnce(new Response("Rate limit", { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    vi.stubGlobal("fetch", fetch429);
    expect((await remoteOkAdapter.fetchJobsWithMeta!()).status).toBe("OK");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("Server error", { status: 500 })));
    expect((await remoteOkAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");

    vi.useFakeTimers();
    vi.stubGlobal("fetch", abortablePendingFetch());
    const promise = remoteOkAdapter.fetchJobsWithMeta!();
    await vi.advanceTimersByTimeAsync(17_000);
    expect((await promise).status).toBe("ERROR");
  });
});

describe("Suite 4: greenhouseAdapter and leverAdapter", () => {
  it("parses Greenhouse boards, India/Worldwide/CountryRestricted/Ambiguous locations, and legacy fetchJobs", async () => {
    process.env.GREENHOUSE_BOARDS = "";
    expect(await greenhouseAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "UNCONFIGURED" });

    process.env.GREENHOUSE_BOARDS = "alpha,beta";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/alpha/")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  id: 10,
                  title: "Software Engineer I",
                  updated_at: "2026-12-16T08:00:00Z",
                  absolute_url: "https://boards.greenhouse.io/alpha/jobs/10",
                  location: { name: "Bengaluru, India" },
                  content: "<p>Build backend APIs</p>",
                },
                {
                  id: 11,
                  title: "Remote Intern",
                  absolute_url: "https://boards.greenhouse.io/alpha/jobs/11",
                  location: { name: "Remote, US Only" },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response("Forbidden", { status: 403 });
      })
    );

    const res = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs[0]).toMatchObject({
      source: "GREENHOUSE",
      sourceId: "alpha:10",
      city: "Bengaluru",
      country: "India",
      experienceLevel: "ENTRY",
      currency: null,
    });
    expect(classifyJobLocation(res.jobs[1]?.location, true).remoteScope).toBe("COUNTRY_RESTRICTED");
    expect(res.boardErrors?.[0]).toMatchObject({ board: "beta", status: 403, kind: "HTTP_PERMANENT" });

    // Legacy fetchJobs returns partial results when at least one board succeeds
    expect(await greenhouseAdapter.fetchJobs()).toHaveLength(2);

    // All boards failing -> ERROR and legacy fetchJobs throws
    process.env.GREENHOUSE_BOARDS = "only-bad";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not found", { status: 404 })));
    expect((await greenhouseAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(greenhouseAdapter.fetchJobs()).rejects.toThrow("only-bad");
  });

  it("parses Lever postings, commitment/location, board diagnostics (UNCONFIGURED/OK/PARTIAL/ERROR), and malformed shapes", async () => {
    process.env.LEVER_BOARDS = "";
    expect(await leverAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "UNCONFIGURED" });

    process.env.LEVER_BOARDS = "good-lv,bad-lv";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/good-lv")) {
          return new Response(
            JSON.stringify([
              {
                id: "lv-1",
                text: "Graduate Trainee Developer",
                hostedUrl: "https://jobs.lever.co/good-lv/lv-1",
                createdAt: 1734300000000,
                categories: { location: "Remote, Worldwide", commitment: "Graduate" },
                descriptionPlain: "Node.js and React",
              },
              {
                id: "lv-2",
                text: "Hybrid Engineer",
                hostedUrl: "https://jobs.lever.co/good-lv/lv-2",
                categories: { location: "Hyderabad, India", commitment: "Full-time" },
              },
              // Malformed entry (missing text)
              { id: "lv-bad", hostedUrl: "https://jobs.lever.co/good-lv/bad" },
            ]),
            { status: 200 }
          );
        }
        return new Response("{invalid", { status: 200 });
      })
    );

    const partial = await leverAdapter.fetchJobsWithMeta!();
    expect(partial.status).toBe("PARTIAL");
    expect(partial.jobs).toHaveLength(2);
    expect(partial.jobs[0]).toMatchObject({
      source: "LEVER",
      sourceId: "good-lv:lv-1",
      employmentType: "GRADUATE",
      workMode: "REMOTE",
      country: "Worldwide",
    });
    expect(partial.jobs[1]).toMatchObject({
      city: "Hyderabad",
      country: "India",
      workMode: null,
    });
    expect(partial.boardErrors?.[0]).toMatchObject({ board: "bad-lv", kind: "INVALID_JSON" });

    // Unexpected non-array payload on OK board yields 0 jobs cleanly
    process.env.LEVER_BOARDS = "shape-lv";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ wrong: true }), { status: 200 })));
    expect(await leverAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    // All boards failing -> ERROR and legacy fetchJobs throws
    process.env.LEVER_BOARDS = "fail-lv";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Unavailable", { status: 503 })));
    expect((await leverAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(leverAdapter.fetchJobs()).rejects.toThrow("fail-lv");
  });
});

describe("Suite 5: ashbyAdapter, workableAdapter, and smartRecruitersAdapter", () => {
  it("tests Ashby UNCONFIGURED/OK/PARTIAL/ERROR, compensation edge cases, and legacy fetchJobs", async () => {
    process.env.ASHBY_BOARDS = "";
    expect(await ashbyAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "UNCONFIGURED" });

    process.env.ASHBY_BOARDS = "ash-good,ash-bad";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/ash-good")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  id: "a1",
                  title: "New Grad SWE",
                  location: "Remote, Global",
                  isRemote: true,
                  jobUrl: "https://jobs.ashbyhq.com/ash-good/a1",
                  compensation: {
                    compensationTierSummary: "₹18 LPA",
                    summaryComponents: [
                      {
                        compensationType: "Salary",
                        interval: "ANNUAL",
                        currencyCode: "INR",
                        minValue: 1800000,
                        maxValue: 1800000,
                      },
                    ],
                  },
                },
                { id: "a-missing-title", title: "  ", applyUrl: "https://jobs.ashbyhq.com/ash-good/x" },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const res = await ashbyAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      source: "ASHBY",
      sourceId: "ash-good:a1",
      currency: "INR",
      salaryMin: 1800000,
      salaryMax: 1800000,
      applicationUrl: "https://jobs.ashbyhq.com/ash-good/a1",
    });

    process.env.ASHBY_BOARDS = "ash-bad";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Err", { status: 404 })));
    expect((await ashbyAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(ashbyAdapter.fetchJobs()).rejects.toThrow("ash-bad");
  });

  it("tests Workable UNCONFIGURED/OK/PARTIAL/ERROR, telecommuting, malformed shapes, and legacy fetchJobs", async () => {
    process.env.WORKABLE_BOARDS = "";
    expect(await workableAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "UNCONFIGURED" });

    process.env.WORKABLE_BOARDS = "wk-good,wk-bad";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/wk-good")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  shortcode: "W10",
                  title: "Fresher QA Engineer",
                  application_url: "https://apply.workable.com/wk-good/j/W10/apply",
                  country: "India",
                  city: "Gurugram",
                  telecommuting: true,
                },
                { shortcode: "W11", title: "Bad URL", url: "javascript:void(0)" },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const res = await workableAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      source: "WORKABLE",
      sourceId: "wk-good:W10",
      city: "Gurugram",
      country: "India",
      workMode: "REMOTE",
      experienceLevel: "ENTRY",
    });

    process.env.WORKABLE_BOARDS = "wk-shape";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ jobs: null }), { status: 200 })));
    expect(await workableAdapter.fetchJobsWithMeta!()).toEqual({ jobs: [], status: "OK" });

    process.env.WORKABLE_BOARDS = "wk-bad";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", { status: 404 })));
    expect((await workableAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(workableAdapter.fetchJobs()).rejects.toThrow("wk-bad");
  });

  it("tests SmartRecruiters UNCONFIGURED/OK/PARTIAL/ERROR, detail enrichment, missing fields, and legacy fetchJobs", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "";
    expect(await smartRecruitersAdapter.fetchJobsWithMeta!()).toEqual({
      jobs: [],
      status: "UNCONFIGURED",
    });

    process.env.SMARTRECRUITERS_BOARDS = "sr-good,sr-bad";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/sr-good/postings?limit=20")) {
          return new Response(
            JSON.stringify({
              content: [
                { id: "1", name: "SDE-1", summary: "<p>Listing summary</p>" },
                { id: "", name: "Missing ID" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes("/sr-good/postings/1")) {
          return new Response(
            JSON.stringify({
              id: "1",
              postingUrl: "https://jobs.smartrecruiters.com/sr-good/1",
              jobAd: { sections: { jobDescription: { text: "<p>Enriched JD</p>" } } },
            }),
            { status: 200 }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const res = await smartRecruitersAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      source: "SMARTRECRUITERS",
      sourceId: "sr-good:1",
      description: "Enriched JD",
      applicationUrl: "https://jobs.smartrecruiters.com/sr-good/1",
    });
    expect(await smartRecruitersAdapter.fetchJobs()).toHaveLength(1);

    process.env.SMARTRECRUITERS_BOARDS = "sr-bad";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", { status: 404 })));
    expect((await smartRecruitersAdapter.fetchJobsWithMeta!()).status).toBe("ERROR");
    await expect(smartRecruitersAdapter.fetchJobs()).rejects.toThrow("sr-bad");
  });
});
