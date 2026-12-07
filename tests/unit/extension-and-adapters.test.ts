import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  detectExtensionPortal,
  mapPackToFormFields,
  type ExtensionApplicationPack,
} from "../../extension/src/field-mapper";
import {
  ashbyAdapter,
  smartRecruitersAdapter,
  workableAdapter,
} from "@/services/discovery/adapters/ats-public";
import { GET as cronGet } from "@/app/api/cron/daily-discovery/route";

describe("Chrome Extension Portal Detection & Field Mapping", () => {
  const samplePack: ExtensionApplicationPack = {
    applicationId: "app-123",
    jobTitle: "Full-Stack Engineer",
    company: "Acme",
    candidate: {
      fullName: "Alex Morgan",
      email: "alex@example.com",
      phone: "+1-555-0199",
      location: "Remote",
      linkedinUrl: "https://linkedin.com/in/alexmorgan",
      githubUrl: "https://github.com/alexmorgan",
      portfolioUrl: "https://alex.dev",
    },
    coverLetter: "I am excited to apply for the Full-Stack Engineer role.",
    answers: [
      {
        question: "Why are you interested in this role?",
        answer: "I enjoy building TypeScript and PostgreSQL systems.",
      },
    ],
  };

  it("detects supported ATS portals and rejects unsupported ones", () => {
    expect(detectExtensionPortal("https://boards.greenhouse.io/acme/jobs/1")).toBe("GREENHOUSE");
    expect(detectExtensionPortal("https://jobs.lever.co/acme/1")).toBe("LEVER");
    expect(detectExtensionPortal("https://jobs.ashbyhq.com/acme/1")).toBe("ASHBY");
    expect(detectExtensionPortal("https://apply.workable.com/acme/j/1")).toBe("WORKABLE");
    expect(detectExtensionPortal("https://unknown-portal.example.com/apply")).toBe("UNSUPPORTED");
  });

  it("maps candidate fields, skips password/captcha inputs, and flags required resume file input", () => {
    const result = mapPackToFormFields(
      "https://boards.greenhouse.io/acme/jobs/1",
      [
        { key: "f1", name: "first_name", type: "text", required: true },
        { key: "f2", name: "last_name", type: "text", required: true },
        { key: "f3", name: "email", type: "email", required: true },
        { key: "f4", name: "resume", type: "file", required: true },
        { key: "f5", name: "g-recaptcha-response", type: "hidden" },
        { key: "f6", name: "portal_password", type: "password" },
        { key: "f7", label: "Why are you interested in this role?", type: "textarea" },
      ],
      samplePack
    );

    expect(result.portal).toBe("GREENHOUSE");
    expect(result.mappings).toEqual([
      { fieldKey: "f1", value: "Alex", matchedBy: "firstName" },
      { fieldKey: "f2", value: "Morgan", matchedBy: "lastName" },
      { fieldKey: "f3", value: "alex@example.com", matchedBy: "email" },
      {
        fieldKey: "f7",
        value: "I enjoy building TypeScript and PostgreSQL systems.",
        matchedBy: "preparedAnswer",
      },
    ]);
    expect(result.skippedSensitive.map((s) => s.key)).toEqual(["f5", "f6"]);
    expect(result.missingRequired.map((m) => m.key)).toEqual(["f4"]);
  });
});

describe("Mocked ATS Job Source Adapters", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.ASHBY_BOARDS;
    delete process.env.WORKABLE_BOARDS;
    delete process.env.SMARTRECRUITERS_BOARDS;
  });

  it("normalizes Ashby, Workable, and SmartRecruiters postings with mocked fetch", async () => {
    process.env.ASHBY_BOARDS = "acme";
    process.env.WORKABLE_BOARDS = "beta";
    process.env.SMARTRECRUITERS_BOARDS = "gamma";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("ashbyhq.com")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  id: "a1",
                  title: "Backend Intern",
                  location: "Remote",
                  isRemote: true,
                  applyUrl: "https://jobs.ashbyhq.com/acme/a1",
                  descriptionPlain: "Node.js internship",
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes("workable.com")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  shortcode: "W1",
                  title: "Frontend Engineer",
                  url: "https://apply.workable.com/beta/j/W1",
                  country: "Germany",
                  city: "Berlin",
                  telecommuting: false,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            content: [
              {
                id: "SR1",
                name: "Data Analyst",
                location: { city: "Toronto", country: "Canada", remote: true },
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const [ashbyJobs, workableJobs, srJobs] = await Promise.all([
      ashbyAdapter.fetchJobs(),
      workableAdapter.fetchJobs(),
      smartRecruitersAdapter.fetchJobs(),
    ]);

    expect(ashbyJobs[0]?.employmentType).toBe("INTERNSHIP");
    expect(ashbyJobs[0]?.atsPlatform).toBe("ASHBY");
    expect(workableJobs[0]?.country).toBe("Germany");
    expect(workableJobs[0]?.atsPlatform).toBe("WORKABLE");
    expect(srJobs[0]?.workMode).toBe("REMOTE");
    expect(srJobs[0]?.atsPlatform).toBe("SMARTRECRUITERS");
  });
});

describe("Cron endpoint authorization", () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("returns 503 when CRON_SECRET is not configured and 401 when bearer token is invalid", async () => {
    const req1 = new NextRequest("http://localhost:3000/api/cron/daily-discovery");
    const res1 = await cronGet(req1);
    expect(res1.status).toBe(503);

    process.env.CRON_SECRET = "super-secret-cron-token";
    const req2 = new NextRequest("http://localhost:3000/api/cron/daily-discovery", {
      headers: { authorization: "Bearer wrong-token" },
    });
    const res2 = await cronGet(req2);
    expect(res2.status).toBe(401);
  });
});
