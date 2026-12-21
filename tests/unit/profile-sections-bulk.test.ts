import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mockRequireApiUser = vi.hoisted(() => vi.fn());
const mockEnsureUserProfile = vi.hoisted(() => vi.fn());
const mockWithUserDb = vi.hoisted(() => vi.fn());

const mockTx = vi.hoisted(() => ({
  profile: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  skill: {
    createMany: vi.fn(),
    upsert: vi.fn(),
  },
  project: {
    create: vi.fn(),
  },
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
  ensureUserProfile: mockEnsureUserProfile,
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: mockWithUserDb,
}));

import { POST } from "@/app/api/profile/sections/route";

const TEST_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "candidate@example.com",
  emailVerified: true,
};

function makeRequest(body: unknown) {
  return new NextRequest("http://localhost/api/profile/sections", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/profile/sections — skills_and_project bulk save & regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: TEST_USER });
    mockEnsureUserProfile.mockResolvedValue({ id: "profile-1", userId: TEST_USER.id });
    mockWithUserDb.mockImplementation(
      async (_userId: string, fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
    );
    mockTx.profile.findUnique.mockResolvedValue({ id: "profile-1" });
    mockTx.profile.create.mockResolvedValue({ id: "profile-created" });
    mockTx.skill.createMany.mockResolvedValue({ count: 2 });
    mockTx.project.create.mockResolvedValue({ id: "proj-1", name: "Analytics App" });
    mockTx.skill.upsert.mockResolvedValue({ id: "skill-1", name: "TypeScript" });
  });

  it("returns 401 when unauthenticated without opening any DB transaction", async () => {
    mockRequireApiUser.mockResolvedValueOnce({
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await POST(
      makeRequest({
        section: "skills_and_project",
        data: { skills: [{ name: "React", category: "TECHNICAL" }] },
      })
    );
    expect(res.status).toBe(401);
    expect(mockWithUserDb).not.toHaveBeenCalled();
  });

  it("returns 400 when payload is invalid or exceeds 50 skills", async () => {
    const tooManySkills = Array.from({ length: 51 }, (_, i) => ({
      name: `Skill ${i + 1}`,
      category: "TECHNICAL",
    }));

    const res = await POST(
      makeRequest({
        section: "skills_and_project",
        data: { skills: tooManySkills },
      })
    );
    expect(res.status).toBe(400);
    expect(mockWithUserDb).not.toHaveBeenCalled();
  });

  it("saves deduplicated skills and optional project in one atomic withUserDb transaction", async () => {
    const res = await POST(
      makeRequest({
        section: "skills_and_project",
        data: {
          skills: [
            { name: "TypeScript", category: "TECHNICAL" },
            { name: "typescript", category: "TECHNICAL" },
            { name: "  React  ", category: "TECHNICAL" },
          ],
          project: {
            name: "Analytics App",
            description: "Built dashboards",
          },
        },
      })
    );

    expect(res.status).toBe(201);
    expect(mockEnsureUserProfile).not.toHaveBeenCalled();
    expect(mockWithUserDb).toHaveBeenCalledTimes(1);
    expect(mockWithUserDb).toHaveBeenCalledWith(TEST_USER.id, expect.any(Function));

    expect(mockTx.skill.createMany).toHaveBeenCalledTimes(1);
    const createManyArg = mockTx.skill.createMany.mock.calls[0]?.[0];
    expect(createManyArg.skipDuplicates).toBe(true);
    expect(createManyArg.data.map((s: { name: string }) => s.name)).toEqual([
      "TypeScript",
      "React",
    ]);
    expect(mockTx.project.create).toHaveBeenCalledTimes(1);
    expect(mockTx.project.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Analytics App",
        description: "Built dashboards",
        userId: TEST_USER.id,
        profileId: "profile-1",
      }),
    });

    const json = await res.json();
    expect(json.item).toEqual({
      skillsAdded: 2,
      project: { id: "proj-1", name: "Analytics App" },
    });
  });

  it("creates profile inside the same transaction when missing and handles skills-only saves", async () => {
    mockTx.profile.findUnique.mockResolvedValueOnce(null);
    mockTx.skill.createMany.mockResolvedValueOnce({ count: 1 });

    const res = await POST(
      makeRequest({
        section: "skills_and_project",
        data: {
          skills: [{ name: "Go", category: "TECHNICAL" }],
          project: null,
        },
      })
    );

    expect(res.status).toBe(201);
    expect(mockWithUserDb).toHaveBeenCalledTimes(1);
    expect(mockTx.profile.create).toHaveBeenCalledWith({
      data: { userId: TEST_USER.id, email: TEST_USER.email },
      select: { id: true },
    });
    expect(mockTx.skill.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ name: "Go", profileId: "profile-created" })],
      skipDuplicates: true,
    });
    expect(mockTx.project.create).not.toHaveBeenCalled();
  });

  it("handles project-only saves without calling skill.createMany", async () => {
    const res = await POST(
      makeRequest({
        section: "skills_and_project",
        data: {
          skills: [],
          project: { name: "CLI Tool", description: null },
        },
      })
    );

    expect(res.status).toBe(201);
    expect(mockWithUserDb).toHaveBeenCalledTimes(1);
    expect(mockTx.skill.createMany).not.toHaveBeenCalled();
    expect(mockTx.project.create).toHaveBeenCalledTimes(1);
  });

  it("propagates project failure atomically within the single transaction and returns sanitized 500", async () => {
    mockTx.project.create.mockRejectedValueOnce(
      new Error("postgresql://user:secret@db.internal/prod insert failed")
    );

    const res = await POST(
      makeRequest({
        section: "skills_and_project",
        data: {
          skills: [{ name: "Rust", category: "TECHNICAL" }],
          project: { name: "Broken Project", description: null },
        },
      })
    );

    expect(res.status).toBe(500);
    expect(mockWithUserDb).toHaveBeenCalledTimes(1);
    const raw = await res.text();
    expect(JSON.parse(raw)).toEqual({
      error: "Could not save skills and project right now. Please try again.",
    });
    expect(raw).not.toContain("secret");
    expect(raw).not.toContain("postgresql://");
  });

  it("preserves existing single-item skill and project API behavior", async () => {
    const skillRes = await POST(
      makeRequest({
        section: "skill",
        data: { name: "TypeScript", category: "TECHNICAL" },
      })
    );
    expect(skillRes.status).toBe(201);
    expect(mockEnsureUserProfile).toHaveBeenCalledTimes(1);
    expect(mockTx.skill.upsert).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: TEST_USER });
    mockEnsureUserProfile.mockResolvedValue({ id: "profile-1", userId: TEST_USER.id });
    mockWithUserDb.mockImplementation(
      async (_userId: string, fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
    );
    mockTx.project.create.mockResolvedValue({ id: "proj-2", name: "Web App" });

    const projRes = await POST(
      makeRequest({
        section: "project",
        data: { name: "Web App", description: "Next.js app" },
      })
    );
    expect(projRes.status).toBe(201);
    expect(mockEnsureUserProfile).toHaveBeenCalledTimes(1);
    expect(mockTx.project.create).toHaveBeenCalledTimes(1);
  });
});
