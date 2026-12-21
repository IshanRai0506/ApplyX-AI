import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ashbyAdapter,
  extractAshbySalary,
  greenhouseAdapter,
  leverAdapter,
  smartRecruitersAdapter,
  workableAdapter,
} from "@/services/discovery/adapters/ats-public";
import { stripHtml } from "@/services/discovery/types";

describe("Stage 7D-B — SmartRecruiters detail enrichment & concurrency", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.SMARTRECRUITERS_BOARDS;
  });

  it("enriches descriptions & qualifications, cleans HTML/scripts, and deduplicates detail fetches", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "acme";
    const detailCalls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/postings?limit=20")) {
          return new Response(
            JSON.stringify({
              content: [
                {
                  id: "sr-1",
                  name: "Software Engineer I",
                  location: { city: "Bengaluru", country: "India", remote: false },
                },
                // Duplicate posting ID should not trigger a second detail request
                {
                  id: "sr-1",
                  name: "Software Engineer I",
                  location: { city: "Bengaluru", country: "India", remote: false },
                },
              ],
            }),
            { status: 200 }
          );
        }

        detailCalls.push(url);
        return new Response(
          JSON.stringify({
            id: "sr-1",
            applyUrl: "https://careers.acme.com/apply/sr-1",
            jobAd: {
              sections: {
                jobDescription: {
                  text: "<script>alert(1)</script><p>Build APIs &amp; microservices.</p>",
                },
                qualifications: {
                  text: "<style>.x{}</style><p>0-1 years of experience in TypeScript.</p>",
                },
              },
            },
          }),
          { status: 200 }
        );
      })
    );

    const res = await smartRecruitersAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    expect(res.jobs).toHaveLength(1);
    expect(detailCalls).toHaveLength(1);
    expect(res.jobs[0]?.applicationUrl).toBe("https://careers.acme.com/apply/sr-1");
    expect(res.jobs[0]?.description).toContain("Build APIs & microservices.");
    expect(res.jobs[0]?.description).toContain("0-1 years of experience in TypeScript.");
    expect(res.jobs[0]?.description).not.toContain("alert(1)");
    expect(res.jobs[0]?.description).not.toContain(".x{}");
    expect(res.jobs[0]?.experienceLevel).toBe("ENTRY");
  });

  it("falls back to summary when detail fails or is malformed, rejects unsafe URLs, and bounds concurrency", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "acme";
    let activeDetails = 0;
    let maxActiveDetails = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/postings?limit=20")) {
          return new Response(
            JSON.stringify({
              content: [
                {
                  id: "sr-1",
                  name: "Engineer 1",
                  summary: "<p>Original listing summary preserved</p>",
                  location: { city: "Pune", country: "India", remote: false },
                },
                ...Array.from({ length: 5 }, (_, i) => ({
                  id: `sr-${i + 2}`,
                  name: `Engineer ${i + 2}`,
                  location: { city: "Pune", country: "India", remote: false },
                })),
              ],
            }),
            { status: 200 }
          );
        }

        activeDetails += 1;
        maxActiveDetails = Math.max(maxActiveDetails, activeDetails);
        await new Promise((r) => setTimeout(r, 15));
        activeDetails -= 1;

        if (url.endsWith("/sr-1")) {
          return new Response("Server Error", { status: 500 });
        }
        if (url.endsWith("/sr-2")) {
          return new Response("{malformed-json", { status: 200 });
        }
        if (url.endsWith("/sr-3")) {
          return new Response(
            JSON.stringify({
              id: "sr-3",
              applyUrl: "javascript:alert(1)",
              jobAd: { sections: { jobDescription: { text: "<p>Valid text</p>" } } },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            id: "ok",
            jobAd: { sections: { jobDescription: { text: "<p>Detailed JD</p>" } } },
          }),
          { status: 200 }
        );
      })
    );

    const res = await smartRecruitersAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    expect(res.jobs).toHaveLength(6);
    expect(maxActiveDetails).toBeLessThanOrEqual(3);
    expect(res.jobs[0]?.description).toBe("Original listing summary preserved");
    expect(res.jobs[1]?.description).toBe("");
    expect(res.jobs[2]?.applicationUrl).toBeNull();
    expect(res.jobs[3]?.description).toBe("Detailed JD");
  });
});

describe("Stage 7D-B — Ashby compensation extraction", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.ASHBY_BOARDS;
  });

  it("extracts annual compensation with explicit currency and preserves ranges", () => {
    expect(
      extractAshbySalary({
        compensationTierSummary: "$120K – $150K",
        summaryComponents: [
          {
            compensationType: "Salary",
            interval: "1 YEAR",
            currencyCode: "USD",
            minValue: 120000,
            maxValue: 150000,
          },
        ],
      })
    ).toEqual({
      salaryRange: "$120K – $150K",
      salaryMin: 120000,
      salaryMax: 150000,
      currency: "USD",
    });
  });

  it("never assumes currency or annual frequency when absent, and handles malformed compensation safely", async () => {
    const noCurrency = extractAshbySalary({
      summaryComponents: [
        { compensationType: "Salary", interval: "1 YEAR", minValue: 80000, maxValue: 100000 },
      ],
    });
    expect(noCurrency.salaryMin).toBe(80000);
    expect(noCurrency.salaryMax).toBe(100000);
    expect(noCurrency.currency).toBeNull();
    expect(noCurrency.salaryRange).toBeTruthy();

    expect(
      extractAshbySalary({
        compensationTierSummary: "$100,000 - $120,000",
        summaryComponents: [
          { compensationType: "Salary", currencyCode: "USD", minValue: 100000, maxValue: 120000 },
        ],
      })
    ).toEqual({
      salaryRange: "$100,000 - $120,000",
      salaryMin: null,
      salaryMax: null,
      currency: "USD",
    });

    expect(
      extractAshbySalary({
        summaryComponents: [
          { compensationType: "Salary", interval: "1 YEAR", currencyCode: "USD", minValue: 200000, maxValue: 100000 },
        ],
      }).salaryMin
    ).toBeNull();

    process.env.ASHBY_BOARDS = "acme";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            jobs: [
              {
                id: "a1",
                title: "Associate Software Engineer",
                applyUrl: "https://jobs.ashbyhq.com/acme/a1",
                compensation: "unexpected-string",
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const res = await ashbyAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]?.salaryMin).toBeNull();
  });
});

describe("Stage 7D-B — General ATS parsing robustness & HTML cleanup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GREENHOUSE_BOARDS;
    delete process.env.LEVER_BOARDS;
    delete process.env.WORKABLE_BOARDS;
  });

  it("strips script/style blocks and decodes entities safely", () => {
    const cleaned = stripHtml(
      `<style>body{color:red}</style><p>React &amp; &quot;TypeScript&quot; &#39;dev&#39;</p><script>evil()</script>`
    );
    expect(cleaned).toBe(`React & "TypeScript" 'dev'`);
  });

  it("isolates malformed listings, missing IDs/titles, and unsafe URLs across Greenhouse, Lever, and Workable", async () => {
    process.env.GREENHOUSE_BOARDS = "gh";
    process.env.LEVER_BOARDS = "lv";
    process.env.WORKABLE_BOARDS = "wk";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("greenhouse.io")) {
          return new Response(
            JSON.stringify({
              jobs: [
                { id: 1, title: "", absolute_url: "https://boards.greenhouse.io/gh/jobs/1" },
                { id: 2, title: "Bad URL", absolute_url: "javascript:alert(1)" },
                {
                  id: 3,
                  title: "Valid GH Role",
                  absolute_url: "https://boards.greenhouse.io/gh/jobs/3",
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes("lever.co")) {
          return new Response(
            JSON.stringify([
              { id: "", text: "Missing ID", hostedUrl: "https://jobs.lever.co/lv/1" },
              { id: "l2", text: "Valid Lever Role", hostedUrl: "https://jobs.lever.co/lv/l2" },
            ]),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            jobs: [
              { shortcode: "w1", title: "Unsafe Workable", url: "data:text/html,hi" },
              { shortcode: "w2", title: "Valid Workable", url: "https://apply.workable.com/wk/j/w2" },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const [gh, lv, wk] = await Promise.all([
      greenhouseAdapter.fetchJobsWithMeta!(),
      leverAdapter.fetchJobsWithMeta!(),
      workableAdapter.fetchJobsWithMeta!(),
    ]);

    expect(gh.jobs).toHaveLength(1);
    expect(gh.jobs[0]?.title).toBe("Valid GH Role");
    expect(lv.jobs).toHaveLength(1);
    expect(lv.jobs[0]?.title).toBe("Valid Lever Role");
    expect(wk.jobs).toHaveLength(1);
    expect(wk.jobs[0]?.title).toBe("Valid Workable");
  });
});
