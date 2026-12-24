import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { himalayasAdapter } from "@/services/discovery/adapters/himalayas";
import { jobicyAdapter } from "@/services/discovery/adapters/jobicy";
import {
  parseWeWorkRemotelyRss,
  weWorkRemotelyAdapter,
} from "@/services/discovery/adapters/weworkremotely";
import { adzunaIndiaAdapter } from "@/services/discovery/adapters/adzuna-india";
import {
  DISCOVERY_SOURCE_REGISTRY,
  getSourceMetadata,
} from "@/services/discovery/registry";

describe("Universal Discovery — Provider Registry & New Adapters", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.ADZUNA_APP_ID;
    delete process.env.ADZUNA_APP_KEY;
  });

  it("registers all 12 modular providers with accurate metadata", () => {
    expect(DISCOVERY_SOURCE_REGISTRY).toHaveLength(12);
    expect(getSourceMetadata("HIMALAYAS")?.integrationType).toBe("OFFICIAL_API");
    expect(getSourceMetadata("JOBICY")?.integrationType).toBe("OFFICIAL_API");
    expect(getSourceMetadata("WEWORKREMOTELY")?.integrationType).toBe("PUBLIC_FEED_RSS");
    expect(getSourceMetadata("ADZUNA_INDIA")?.requiresCredentials).toBe(true);
    expect(getSourceMetadata("GREENHOUSE")?.indiaFocus).toBe("HIGH");
  });

  it("normalizes Himalayas jobs with location restrictions, salary, and safe URLs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          jobs: [
            {
              guid: "him-1",
              title: "Software Engineer Intern",
              companyName: "Acme Global",
              description: "<p>Build APIs with TypeScript</p><script>alert(1)</script>",
              employmentType: "Internship",
              locationRestrictions: [],
              applicationLink: "https://himalayas.app/jobs/him-1",
              pubDate: 1735000000,
              minSalary: 50000,
              maxSalary: 70000,
              currency: "USD",
            },
            {
              guid: "him-2",
              title: "Backend Engineer",
              companyName: "US Corp",
              locationRestrictions: ["United States"],
              applicationLink: "javascript:alert(1)",
            },
          ],
        }),
      })
    );

    const result = await himalayasAdapter.fetchJobsWithMeta!();
    expect(result.status).toBe("OK");
    expect(result.jobs).toHaveLength(2);
    expect(result.jobs[0]?.location).toBe("Remote - Worldwide");
    expect(result.jobs[0]?.employmentType).toBe("INTERNSHIP");
    expect(result.jobs[0]?.description).not.toContain("<script>");
    expect(result.jobs[0]?.salaryRange).toBe("USD 50,000-70,000");
    // Unsafe javascript: URL dropped
    expect(result.jobs[1]?.applicationUrl).toBeNull();
    expect(result.jobs[1]?.location).toBe("Remote (United States)");
  });

  it("normalizes Jobicy jobs and returns INVALID_JSON on malformed payloads", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          jobs: [
            {
              id: 901,
              url: "https://jobicy.com/jobs/901",
              jobTitle: "Junior Frontend Engineer",
              companyName: "RemoteCo",
              jobType: ["Full-Time"],
              jobGeo: "India",
              jobDescription: "<p>React and TypeScript</p>",
              pubDate: "2026-12-20T00:00:00Z",
              annualSalaryMin: "1200000",
              annualSalaryMax: "1800000",
              salaryCurrency: "INR",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ unexpected: true }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const okRes = await jobicyAdapter.fetchJobsWithMeta!();
    expect(okRes.status).toBe("OK");
    expect(okRes.jobs[0]?.country).toBe("India");
    expect(okRes.jobs[0]?.experienceLevel).toBe("ENTRY");

    const badRes = await jobicyAdapter.fetchJobsWithMeta!();
    expect(badRes.status).toBe("ERROR");
    expect(badRes.error).toBe("INVALID_JSON");
  });

  it("parses We Work Remotely RSS safely and respects abort cancellation", async () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss><channel>
        <item>
          <title><![CDATA[Stripe: Graduate Software Engineer]]></title>
          <region><![CDATA[Worldwide]]></region>
          <link>https://weworkremotely.com/remote-jobs/stripe-grad</link>
          <guid>wwr-1</guid>
          <description><![CDATA[<p>Entry level role</p><script>bad()</script>]]></description>
          <pubDate>Tue, 22 Dec 2026 06:00:00 +0000</pubDate>
        </item>
      </channel></rss>`;

    const parsed = parseWeWorkRemotelyRss(sampleXml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.company).toBe("Stripe");
    expect(parsed[0]?.title).toBe("Graduate Software Engineer");
    expect(parsed[0]?.employmentType).toBe("GRADUATE");
    expect(parsed[0]?.description).not.toContain("<script>");

    const controller = new AbortController();
    controller.abort();
    const cancelled = await weWorkRemotelyAdapter.fetchJobsWithMeta!({
      signal: controller.signal,
    });
    expect(cancelled.status).toBe("ERROR");
    expect(cancelled.error).toBe("CANCELLED");
  });

  it("returns UNCONFIGURED for Adzuna India without credentials and parses results when configured", async () => {
    const unconf = await adzunaIndiaAdapter.fetchJobsWithMeta!();
    expect(unconf.status).toBe("UNCONFIGURED");
    expect(unconf.jobs).toEqual([]);

    process.env.ADZUNA_APP_ID = "test-id";
    process.env.ADZUNA_APP_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              id: "adz-1",
              title: "<b>Software Engineer Fresher</b>",
              description: "0-1 years experience in Bengaluru",
              created: "2026-12-23T08:00:00Z",
              redirect_url: "https://www.adzuna.in/details/1",
              company: { display_name: "Infosys" },
              location: { display_name: "Bengaluru, India" },
              salary_min: 500000,
              salary_max: 800000,
            },
          ],
        }),
      })
    );

    const conf = await adzunaIndiaAdapter.fetchJobsWithMeta!();
    expect(conf.status).toBe("OK");
    expect(conf.jobs).toHaveLength(1);
    expect(conf.jobs[0]?.title).toBe("Software Engineer Fresher");
    expect(conf.jobs[0]?.country).toBe("India");
    expect(conf.jobs[0]?.experienceLevel).toBe("ENTRY");
  });
});
