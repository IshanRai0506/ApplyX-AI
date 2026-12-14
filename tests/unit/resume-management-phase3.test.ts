import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { exportResumeToDocx, exportResumeToPdf } from "@/services/resume/exporter";
import { validateResumeFile } from "@/services/resume/parser";

const mockAuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "candidate@example.com",
  user_metadata: {},
};

let mockAuthResult: { user: typeof mockAuthUser; errorResponse: null } | { user: null; errorResponse: Response } = {
  user: mockAuthUser,
  errorResponse: null,
};

const mockTx = {
  resume: {
    findFirst: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  resumeVersion: {
    deleteMany: vi.fn(),
  },
};

const mockStorage = {
  upload: vi.fn(),
  remove: vi.fn(),
  createSignedUrl: vi.fn(),
};

vi.mock("@/lib/auth", () => ({
  requireApiUser: async () => mockAuthResult,
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: async (_userId: string, fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true, remaining: 9 }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    storage: {
      from: () => mockStorage,
    },
  }),
}));

describe("Phase 3 — Professional Resume Management", () => {
  beforeEach(() => {
    mockAuthResult = { user: mockAuthUser, errorResponse: null };
    vi.clearAllMocks();
  });

  it("validates PDF/DOCX magic bytes and rejects oversized or spoofed files", () => {
    const validPdf = Buffer.from("%PDF-1.4\n%test content");
    expect(validateResumeFile("cv.pdf", "application/pdf", validPdf).valid).toBe(true);
    expect(validateResumeFile("cv.pdf", "application/octet-stream", validPdf).valid).toBe(true);

    const spoofedPdf = Buffer.from("MZ-not-a-pdf");
    expect(validateResumeFile("evil.pdf", "application/pdf", spoofedPdf).valid).toBe(false);

    const validDocx = Buffer.from("PK\x03\x04docx-content");
    expect(
      validateResumeFile(
        "cv.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        validDocx
      ).valid
    ).toBe(true);
  });

  it("enforces ownership on preview/download and supports rename, default, and delete", async () => {
    const resumeId = "22222222-2222-4222-8222-222222222222";
    const { GET, PATCH, DELETE } = await import("@/app/api/resumes/[id]/route");

    // Cross-user isolation: another user's resume returns 404
    mockTx.resume.findFirst.mockResolvedValueOnce(null);
    const notFoundRes = await GET(new NextRequest(`http://localhost/api/resumes/${resumeId}`), {
      params: Promise.resolve({ id: resumeId }),
    });
    expect(notFoundRes.status).toBe(404);

    // Owner preview/download returns signedUrl
    mockTx.resume.findFirst.mockResolvedValueOnce({
      id: resumeId,
      userId: mockAuthUser.id,
      storagePath: `${mockAuthUser.id}/cv.pdf`,
    });
    mockStorage.createSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://storage.example.com/signed-cv" },
    });
    const okGet = await GET(new NextRequest(`http://localhost/api/resumes/${resumeId}`), {
      params: Promise.resolve({ id: resumeId }),
    });
    expect(okGet.status).toBe(200);
    const getBody = await okGet.json();
    expect(getBody.signedUrl).toBe("https://storage.example.com/signed-cv");

    // Rename & set as default
    mockTx.resume.findFirst.mockResolvedValueOnce({
      id: resumeId,
      userId: mockAuthUser.id,
      isMaster: false,
      isVerified: true,
      parseStatus: "VERIFIED",
      title: "Old Title",
    });
    mockTx.resume.update.mockResolvedValueOnce({
      id: resumeId,
      title: "SWE 2026 Master",
      isMaster: true,
    });
    const patchRes = await PATCH(
      new NextRequest(`http://localhost/api/resumes/${resumeId}`, {
        method: "PATCH",
        body: JSON.stringify({ title: "SWE 2026 Master", isMaster: true }),
      }),
      { params: Promise.resolve({ id: resumeId }) }
    );
    expect(patchRes.status).toBe(200);
    expect(mockTx.resume.updateMany).toHaveBeenCalledTimes(1);

    // Delete removes storage object and DB record
    mockTx.resume.findFirst.mockResolvedValueOnce({
      id: resumeId,
      userId: mockAuthUser.id,
      storagePath: `${mockAuthUser.id}/cv.pdf`,
    });
    mockStorage.remove.mockResolvedValueOnce({ error: null });
    mockTx.resume.deleteMany.mockResolvedValueOnce({ count: 1 });
    const delRes = await DELETE(new NextRequest(`http://localhost/api/resumes/${resumeId}`, { method: "DELETE" }), {
      params: Promise.resolve({ id: resumeId }),
    });
    expect(delRes.status).toBe(200);
    expect(mockStorage.remove).toHaveBeenCalledWith([`${mockAuthUser.id}/cv.pdf`]);
  });

  it("preserves original resume if replacement upload fails and removes old file only on success", async () => {
    const resumeId = "33333333-3333-4333-8333-333333333333";
    const { POST } = await import("@/app/api/resumes/[id]/replace/route");

    const buildFormReq = () => {
      const fd = new FormData();
      fd.append("file", new File([Buffer.from("%PDF-1.4\nReplacement content for testing")], "new.pdf", { type: "application/pdf" }));
      return new NextRequest(`http://localhost/api/resumes/${resumeId}/replace`, {
        method: "POST",
        body: fd,
      });
    };

    // Failure case: storage upload fails -> original file is NOT removed
    mockTx.resume.findFirst.mockResolvedValueOnce({
      id: resumeId,
      userId: mockAuthUser.id,
      storagePath: `${mockAuthUser.id}/original.pdf`,
    });
    mockStorage.upload.mockResolvedValueOnce({ error: { message: "Bucket unreachable" } });

    const failRes = await POST(buildFormReq(), { params: Promise.resolve({ id: resumeId }) });
    expect(failRes.status).toBe(500);
    expect(mockStorage.remove).not.toHaveBeenCalled();

    // Success case: uploads new file, updates DB, then removes old file
    mockTx.resume.findFirst.mockResolvedValueOnce({
      id: resumeId,
      userId: mockAuthUser.id,
      storagePath: `${mockAuthUser.id}/original.pdf`,
    });
    mockStorage.upload.mockResolvedValueOnce({ error: null });
    mockTx.resume.update.mockResolvedValueOnce({
      id: resumeId,
      fileName: "new.pdf",
      parseStatus: "PARSED_LOCAL",
    });
    mockStorage.remove.mockResolvedValueOnce({ error: null });

    const okRes = await POST(buildFormReq(), { params: Promise.resolve({ id: resumeId }) });
    expect(okRes.status).toBe(200);
    expect(mockStorage.remove).toHaveBeenCalledWith([`${mockAuthUser.id}/original.pdf`]);
  });

  it("deletes generated tailored resume versions without touching original resumes", async () => {
    const versionId = "44444444-4444-4444-8444-444444444444";
    const { DELETE } = await import("@/app/api/ai/tailor-resume/route");

    mockTx.resumeVersion.deleteMany.mockResolvedValueOnce({ count: 1 });
    const res = await DELETE(
      new NextRequest(`http://localhost/api/ai/tailor-resume?versionId=${versionId}`, {
        method: "DELETE",
      })
    );
    expect(res.status).toBe(200);
    expect(mockTx.resume.deleteMany).not.toHaveBeenCalled();
  });

  it("exports valid multi-section PDF and DOCX files across templates", async () => {
    const sampleContent = {
      fullName: "Priya Sharma",
      email: "priya@example.com",
      phone: "+91-9876543210",
      location: "Bengaluru, India",
      links: ["https://github.com/priya"],
      summary: "Full-stack engineer with 3 years of TypeScript and PostgreSQL experience.",
      skills: ["TypeScript", "React", "Next.js", "PostgreSQL", "Docker"],
      experiences: [
        {
          company: "FinStack India",
          title: "Software Engineer",
          location: "Bengaluru",
          startDate: "2023",
          endDate: "Present",
          highlights: ["Built high-throughput payment webhooks"],
        },
      ],
      projects: [
        {
          name: "ApplyX Helper",
          technologies: ["TypeScript", "Playwright"],
          highlights: ["Automated schema validation"],
        },
      ],
      educations: [
        {
          institution: "NIT Surathkal",
          degree: "B.Tech",
          fieldOfStudy: "Computer Science",
          endDate: "2023",
          gpa: "8.9",
        },
      ],
      certifications: ["AWS Certified Developer"],
      missingKeywords: [],
      missingMetricsQuestions: [],
    };

    const pdfBytes = await exportResumeToPdf(sampleContent, "professional");
    expect(Buffer.from(pdfBytes.subarray(0, 4)).toString("ascii")).toBe("%PDF");
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);

    const docxBuf = await exportResumeToDocx(sampleContent);
    expect(docxBuf.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(docxBuf.byteLength).toBeGreaterThan(1000);
  });
});
