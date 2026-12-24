import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit, resetMemoryRateLimiter } from "@/lib/rate-limit";
import { getAuthCallbackUrl } from "@/lib/url";

const {
  mockRequireApiUser,
  mockWithUserDb,
  mockCreateAdmin,
  mockCreateServer,
  txMock,
} = vi.hoisted(() => ({
  mockRequireApiUser: vi.fn(),
  mockWithUserDb: vi.fn(),
  mockCreateAdmin: vi.fn(),
  mockCreateServer: vi.fn(),
  txMock: {
    resume: { findFirst: vi.fn(), findMany: vi.fn() },
    aiUsageLog: { deleteMany: vi.fn() },
    generatedDocument: { deleteMany: vi.fn() },
    interviewSession: { deleteMany: vi.fn() },
    notification: { deleteMany: vi.fn() },
    reminder: { deleteMany: vi.fn() },
    applicationAnswer: { deleteMany: vi.fn() },
    application: { deleteMany: vi.fn() },
    coverLetter: { deleteMany: vi.fn() },
    resumeVersion: { deleteMany: vi.fn() },
    savedJob: { deleteMany: vi.fn() },
    jobMatch: { deleteMany: vi.fn() },
    jobAnalysis: { deleteMany: vi.fn() },
    job: { deleteMany: vi.fn() },
    profile: { deleteMany: vi.fn() },
  },
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
  ensureUserProfile: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: mockWithUserDb,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: mockCreateAdmin,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateServer,
}));

import { GET as getResumeFile } from "@/app/api/resumes/[id]/file/route";
import { DELETE as deleteProfile } from "@/app/api/profile/route";
import { POST as uploadResume } from "@/app/api/resumes/route";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const RESUME_ID = "33333333-3333-4333-8333-333333333333";

describe("Security Audit Regression Fixes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMemoryRateLimiter();
    mockRequireApiUser.mockResolvedValue({
      user: { id: USER_ID, email: "user@example.com", emailVerified: true },
    });
    mockWithUserDb.mockImplementation(async (_userId: string, fn: (tx: typeof txMock) => unknown) =>
      fn(txMock)
    );
    mockCreateServer.mockResolvedValue({
      auth: { signOut: vi.fn().mockResolvedValue({}) },
    });
  });

  describe("Open redirect hardening", () => {
    it("sanitizes backslash, protocol-relative, and CRLF redirect paths", () => {
      const base = "https://apply-x-ai.vercel.app";
      for (const bad of ["//evil.com", "/\\evil.com", "/dashboard\r\nSet-Cookie:a=b"]) {
        const result = getAuthCallbackUrl(bad, base);
        expect(result).toBe(`${base}/api/auth/callback?next=%2Fdashboard`);
      }
      expect(getAuthCallbackUrl("/dashboard/jobs?saved=true", base)).toBe(
        `${base}/api/auth/callback?next=%2Fdashboard%2Fjobs%3Fsaved%3Dtrue`
      );
    });
  });

  describe("Rate limiter isolation", () => {
    it("enforces separate limits per key without losing strict caps", async () => {
      const high1 = await checkRateLimit("high_key", {
        requests: 50,
        windowSeconds: 60,
        forceMemory: true,
      });
      expect(high1.allowed).toBe(true);
      expect(high1.limit).toBe(50);

      const strict1 = await checkRateLimit("strict_key", {
        requests: 2,
        windowSeconds: 60,
        forceMemory: true,
      });
      const strict2 = await checkRateLimit("strict_key", {
        requests: 2,
        windowSeconds: 60,
        forceMemory: true,
      });
      const strict3 = await checkRateLimit("strict_key", {
        requests: 2,
        windowSeconds: 60,
        forceMemory: true,
      });
      expect(strict1.allowed).toBe(true);
      expect(strict2.allowed).toBe(true);
      expect(strict3.allowed).toBe(false);
    });
  });

  describe("GET /api/resumes/[id]/file hardening", () => {
    it("rejects cross-user or traversal storagePath with 403", async () => {
      const downloadSpy = vi.fn();
      mockCreateAdmin.mockReturnValue({
        storage: { from: () => ({ download: downloadSpy }) },
      });

      txMock.resume.findFirst.mockResolvedValueOnce({
        id: RESUME_ID,
        userId: USER_ID,
        storagePath: `${OTHER_USER_ID}/secret.pdf`,
        fileName: "secret.pdf",
        fileMimeType: "application/pdf",
      });

      const res1 = await getResumeFile(
        new NextRequest(`http://localhost/api/resumes/${RESUME_ID}/file`),
        { params: Promise.resolve({ id: RESUME_ID }) }
      );
      expect(res1.status).toBe(403);
      expect(downloadSpy).not.toHaveBeenCalled();

      txMock.resume.findFirst.mockResolvedValueOnce({
        id: RESUME_ID,
        userId: USER_ID,
        storagePath: `${USER_ID}/../${OTHER_USER_ID}/secret.pdf`,
        fileName: "secret.pdf",
        fileMimeType: "application/pdf",
      });

      const res2 = await getResumeFile(
        new NextRequest(`http://localhost/api/resumes/${RESUME_ID}/file`),
        { params: Promise.resolve({ id: RESUME_ID }) }
      );
      expect(res2.status).toBe(403);
      expect(downloadSpy).not.toHaveBeenCalled();
    });

    it("forces attachment and octet-stream for non-PDF files to prevent inline XSS", async () => {
      mockCreateAdmin.mockReturnValue({
        storage: {
          from: () => ({
            download: vi.fn().mockResolvedValue({
              data: new Blob(["<script>alert(1)</script>"], { type: "text/html" }),
              error: null,
            }),
          }),
        },
      });
      txMock.resume.findFirst.mockResolvedValueOnce({
        id: RESUME_ID,
        userId: USER_ID,
        storagePath: `${USER_ID}/resume.html`,
        fileName: "resume.html",
        fileMimeType: "text/html",
      });

      const res = await getResumeFile(
        new NextRequest(`http://localhost/api/resumes/${RESUME_ID}/file`),
        { params: Promise.resolve({ id: RESUME_ID }) }
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Disposition")).toMatch(/^attachment;/);
      expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    });
  });

  describe("DELETE /api/profile completeness & error handling", () => {
    it("deletes notification, reminder, and applicationAnswer rows and deletes storage after DB", async () => {
      const callOrder: string[] = [];
      const removeSpy = vi.fn().mockImplementation(async () => {
        callOrder.push("storage_remove");
        return { error: null };
      });
      const deleteUserSpy = vi.fn().mockImplementation(async () => {
        callOrder.push("auth_delete");
        return { error: null };
      });

      txMock.resume.findMany.mockResolvedValueOnce([
        { storagePath: `${USER_ID}/a.pdf` },
        { storagePath: `${OTHER_USER_ID}/must-skip.pdf` },
      ]);
      txMock.profile.deleteMany.mockImplementationOnce(async () => {
        callOrder.push("db_delete");
        return { count: 1 };
      });
      mockCreateAdmin.mockReturnValue({
        storage: { from: () => ({ remove: removeSpy }) },
        auth: { admin: { deleteUser: deleteUserSpy } },
      });

      const res = await deleteProfile();
      expect(res.status).toBe(200);
      expect(txMock.notification.deleteMany).toHaveBeenCalledWith({ where: { userId: USER_ID } });
      expect(txMock.reminder.deleteMany).toHaveBeenCalledWith({ where: { userId: USER_ID } });
      expect(txMock.applicationAnswer.deleteMany).toHaveBeenCalledWith({
        where: { userId: USER_ID },
      });
      // Only own storage path passed to remove
      expect(removeSpy).toHaveBeenCalledWith([`${USER_ID}/a.pdf`]);
      expect(callOrder).toEqual(["db_delete", "storage_remove", "auth_delete"]);
    });

    it("returns 500 if Supabase Auth user deletion fails instead of reporting success", async () => {
      txMock.resume.findMany.mockResolvedValueOnce([]);
      mockCreateAdmin.mockReturnValue({
        storage: { from: () => ({ remove: vi.fn() }) },
        auth: {
          admin: {
            deleteUser: vi.fn().mockResolvedValue({ error: { message: "Auth API unavailable" } }),
          },
        },
      });

      const res = await deleteProfile();
      expect(res.status).toBe(500);
      const body = (await res.json()) as { deleted?: boolean; error?: string };
      expect(body.deleted).toBeUndefined();
      expect(body.error).toMatch(/authentication removal failed/i);
    });
  });

  describe("POST /api/resumes oversized upload guard", () => {
    it("rejects files over 10 MB with 413 before buffering file bytes", async () => {
      const arrayBufferSpy = vi.fn().mockResolvedValue(new ArrayBuffer(0));
      const fakeBigFile = new File(["%PDF"], "big.pdf", { type: "application/pdf" });
      Object.defineProperty(fakeBigFile, "size", { value: 11 * 1024 * 1024 });
      fakeBigFile.arrayBuffer = arrayBufferSpy;

      const formData = {
        get: (key: string) => (key === "file" ? fakeBigFile : null),
      } as unknown as FormData;
      const req = new NextRequest("http://localhost/api/resumes", { method: "POST" });
      vi.spyOn(req, "formData").mockResolvedValueOnce(formData);

      const res = await uploadResume(req);
      expect(res.status).toBe(413);
      expect(arrayBufferSpy).not.toHaveBeenCalled();
    });
  });
});
