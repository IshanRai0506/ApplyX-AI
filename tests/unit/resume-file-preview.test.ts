import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockAuthUser = { id: "11111111-1111-4111-8111-111111111111" };
let mockResume: Record<string, unknown> | null = null;
let mockDownloadResult: { data: Blob | null; error: { message: string } | null } = {
  data: null,
  error: null,
};

vi.mock("@/lib/auth", () => ({
  requireApiUser: vi.fn(async () => ({ user: mockAuthUser, errorResponse: null })),
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: async (_userId: string, fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      resume: {
        findFirst: vi.fn(async () => mockResume),
      },
    }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    storage: {
      from: () => ({
        download: vi.fn(async () => mockDownloadResult),
      }),
    },
  }),
}));

describe("GET /api/resumes/[id]/file", () => {
  const validId = "33333333-3333-4333-8333-333333333333";

  beforeEach(() => {
    mockResume = null;
    mockDownloadResult = { data: null, error: null };
  });

  it("rejects invalid UUID with 400", async () => {
    const { GET } = await import("@/app/api/resumes/[id]/file/route");
    const req = new NextRequest("http://localhost:3000/api/resumes/not-a-uuid/file");
    const res = await GET(req, { params: Promise.resolve({ id: "not-a-uuid" }) });
    expect(res.status).toBe(400);
  });

  it("returns 404 when resume is missing or owned by another user", async () => {
    const { GET } = await import("@/app/api/resumes/[id]/file/route");
    const req = new NextRequest(`http://localhost:3000/api/resumes/${validId}/file`);
    const res = await GET(req, { params: Promise.resolve({ id: validId }) });
    expect(res.status).toBe(404);
  });

  it("streams PDF inline with private no-store cache headers", async () => {
    mockResume = {
      id: validId,
      userId: mockAuthUser.id,
      fileName: "resume.pdf",
      fileMimeType: "application/pdf",
      storagePath: `${mockAuthUser.id}/resume.pdf`,
    };
    mockDownloadResult = {
      data: new Blob(["%PDF-1.4 sample"], { type: "application/pdf" }),
      error: null,
    };

    const { GET } = await import("@/app/api/resumes/[id]/file/route");
    const req = new NextRequest(`http://localhost:3000/api/resumes/${validId}/file`);
    const res = await GET(req, { params: Promise.resolve({ id: validId }) });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe('inline; filename="resume.pdf"');
    expect(res.headers.get("Cache-Control")).toContain("private");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("sets attachment disposition when download=1", async () => {
    mockResume = {
      id: validId,
      userId: mockAuthUser.id,
      fileName: 'my "resume".pdf',
      fileMimeType: "application/pdf",
      storagePath: `${mockAuthUser.id}/resume.pdf`,
    };
    mockDownloadResult = {
      data: new Blob(["%PDF-1.4 sample"], { type: "application/pdf" }),
      error: null,
    };

    const { GET } = await import("@/app/api/resumes/[id]/file/route");
    const req = new NextRequest(`http://localhost:3000/api/resumes/${validId}/file?download=1`);
    const res = await GET(req, { params: Promise.resolve({ id: validId }) });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="my _resume_.pdf"');
  });
});
