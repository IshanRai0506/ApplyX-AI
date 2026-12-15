import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { recommendBestResume } from "@/services/applications/resume-recommender";
import { validateStatusTransition } from "@/services/applications/status";
import { mapPackToFormFields } from "../../extension/src/field-mapper";

const mockAuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "applicant@example.com",
  user_metadata: {},
};

let mockAuthState: { user: typeof mockAuthUser; errorResponse: null } | { user: null; errorResponse: NextResponse } = {
  user: mockAuthUser,
  errorResponse: null,
};

const mockTx = {
  profile: { findUnique: vi.fn() },
  application: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  resume: { findMany: vi.fn() },
  applicationEvent: { create: vi.fn() },
};

vi.mock("@/lib/auth", () => ({
  requireApiUser: async () => mockAuthState,
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: async (_userId: string, fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx),
}));

const samplePack = {
  applicationId: "app-123",
  jobTitle: "Full Stack Engineer",
  company: "Razorpay",
  candidate: {
    fullName: "Priya Sharma",
    email: "priya@example.com",
    phone: "+91-9876543210",
    location: "Bengaluru, India",
    linkedinUrl: "https://linkedin.com/in/priya",
    githubUrl: "https://github.com/priya",
    portfolioUrl: "https://priya.dev",
  },
  coverLetter: "Excited to contribute to Razorpay.",
  answers: [{ question: "Why do you want to work here?", answer: "Strong fintech alignment." }],
};

describe("Phase 5 — ATS Adapters & Chrome Extension Mapping", () => {
  it("maps Ashby and Workable fields, selects matching dropdown options, and prevents duplicate fills", () => {
    const ashby = mapPackToFormFields(
      "https://jobs.ashbyhq.com/acme/role-1/application",
      [
        { key: "a1", name: "_systemfield_name", type: "text", required: true },
        { key: "a2", name: "_systemfield_email", type: "email", required: true },
        {
          key: "a3",
          name: "location",
          type: "select-one",
          options: ["San Francisco", "Bengaluru, India", "London"],
        },
        { key: "a4", name: "already", label: "Phone", type: "tel", alreadyFilled: true },
      ],
      samplePack
    );
    expect(ashby.portal).toBe("ASHBY");
    expect(ashby.mappings).toEqual([
      { fieldKey: "a1", value: "Priya Sharma", matchedBy: "fullName" },
      { fieldKey: "a2", value: "priya@example.com", matchedBy: "email" },
      { fieldKey: "a3", value: "Bengaluru, India", matchedBy: "location" },
    ]);

    const workable = mapPackToFormFields(
      "https://apply.workable.com/acme/j/ABC123/",
      [
        { key: "w1", name: "firstname", type: "text", required: true },
        { key: "w2", name: "lastname", type: "text", required: true },
        { key: "w3", name: "resume", type: "file", required: true },
      ],
      samplePack
    );
    expect(workable.portal).toBe("WORKABLE");
    expect(workable.mappings).toEqual([
      { fieldKey: "w1", value: "Priya", matchedBy: "firstName" },
      { fieldKey: "w2", value: "Sharma", matchedBy: "lastName" },
    ]);
    expect(workable.missingRequired).toHaveLength(1);
    expect(workable.missingRequired[0]?.key).toBe("w3");
  });

  it("refuses to guess field mappings on unsupported ATS portals", () => {
    const unsupported = mapPackToFormFields(
      "https://careers.randomcorp.com/apply",
      [{ key: "x1", name: "email", type: "email", required: true }],
      samplePack
    );
    expect(unsupported.portal).toBe("UNSUPPORTED");
    expect(unsupported.mappings).toHaveLength(0);
    expect(unsupported.unsupportedFields).toHaveLength(1);
  });
});

describe("Phase 5 — Resume Recommender, Status Transitions & Extension API", () => {
  beforeEach(() => {
    mockAuthState = { user: mockAuthUser, errorResponse: null };
    vi.clearAllMocks();
  });

  it("recommends the most relevant resume based on job skills, title, and verification", () => {
    const rec = recommendBestResume(
      [
        {
          id: "r1",
          title: "Marketing Resume",
          fileName: "marketing.pdf",
          isMaster: false,
          isVerified: true,
          extractedText: "SEO, Google Ads, Content Strategy",
        },
        {
          id: "r2",
          title: "Backend TypeScript Resume",
          fileName: "backend.pdf",
          isMaster: true,
          isVerified: true,
          extractedText: "TypeScript, PostgreSQL, Node.js, Docker",
        },
      ],
      ["TypeScript", "PostgreSQL"],
      "Backend Software Engineer",
      "Build scalable TypeScript and PostgreSQL APIs."
    );

    expect(rec.recommendedResumeId).toBe("r2");
    expect(rec.reason).toContain("Backend TypeScript Resume");
  });

  it("enforces honest application status transitions and confirmation gates", () => {
    expect(
      validateStatusTransition({ from: "READY_TO_APPLY", to: "AUTOFILLED" }).valid
    ).toBe(true);
    expect(
      validateStatusTransition({ from: "AUTOFILLED", to: "AWAITING_SUBMISSION" }).valid
    ).toBe(true);
    expect(
      validateStatusTransition({ from: "AWAITING_SUBMISSION", to: "SUBMITTED", userConfirmed: false }).valid
    ).toBe(false);
    expect(
      validateStatusTransition({ from: "AWAITING_SUBMISSION", to: "SUBMITTED", userConfirmed: true }).valid
    ).toBe(true);
  });

  it("secures /api/extension/packs and records AUTOFILLED transitions for owner only", async () => {
    const { GET, POST } = await import("@/app/api/extension/packs/route");

    mockAuthState = {
      user: null,
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
    const unauthRes = await GET();
    expect(unauthRes.status).toBe(401);

    mockAuthState = { user: mockAuthUser, errorResponse: null };
    mockTx.profile.findUnique.mockResolvedValueOnce({
      fullName: "Priya Sharma",
      email: "priya@example.com",
    });
    mockTx.application.findMany.mockResolvedValueOnce([]);
    mockTx.resume.findMany.mockResolvedValueOnce([]);

    const okGet = await GET();
    expect(okGet.status).toBe(200);

    const appId = "55555555-5555-4555-8555-555555555555";
    mockTx.application.findFirst.mockResolvedValueOnce({
      id: appId,
      userId: mockAuthUser.id,
      status: "READY_TO_APPLY",
    });
    mockTx.application.update.mockResolvedValueOnce({
      id: appId,
      status: "AUTOFILLED",
    });

    const okPost = await POST(
      new NextRequest("http://localhost/api/extension/packs", {
        method: "POST",
        body: JSON.stringify({
          applicationId: appId,
          filledCount: 5,
          missingCount: 1,
          portal: "GREENHOUSE",
        }),
      })
    );
    expect(okPost.status).toBe(200);
    const body = await okPost.json();
    expect(body.application.status).toBe("AUTOFILLED");
  });
});
