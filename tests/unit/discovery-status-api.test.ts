import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mockRequireApiUser = vi.hoisted(() => vi.fn());
const mockDiscoveryRunFindMany = vi.hoisted(() => vi.fn());
const mockJobCount = vi.hoisted(() => vi.fn());
const mockNotificationFindMany = vi.hoisted(() => vi.fn());
const mockWithUserDb = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    discoveryRun: {
      findMany: mockDiscoveryRunFindMany,
    },
    job: {
      count: mockJobCount,
    },
  },
  withUserDb: mockWithUserDb,
}));

import { GET } from "@/app/api/discovery/status/route";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";

function applyPrismaSelect<T extends Record<string, unknown>>(
  row: T,
  select?: Record<string, boolean>
): Record<string, unknown> {
  if (!select) return { ...row };
  const projected: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled && key in row) {
      projected[key] = row[key];
    }
  }
  return projected;
}

describe("Stage 7F-E6A — DiscoveryRun API projections and safe diagnostics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiUser.mockResolvedValue({ user: { id: TEST_USER_ID } });
    mockJobCount.mockResolvedValue(42);
    mockNotificationFindMany.mockResolvedValue([]);
    mockWithUserDb.mockImplementation(
      async (_userId: string, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          notification: {
            findMany: mockNotificationFindMany,
          },
        })
    );
  });

  it("returns 401 when unauthenticated without querying DiscoveryRun", async () => {
    mockRequireApiUser.mockResolvedValueOnce({
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await GET();
    expect(res.status).toBe(401);
    expect(mockDiscoveryRunFindMany).not.toHaveBeenCalled();
  });

  it("uses an explicit safe select excluding errors and sourceStatuses while preserving status and summary fields", async () => {
    const dbRow = {
      id: "run-1",
      triggeredBy: "CRON",
      status: "PARTIAL",
      sourcesQueried: 8,
      jobsFound: 15,
      newJobs: 4,
      expiredRemoved: 1,
      matchesCreated: 12,
      startedAt: new Date("2026-12-21T06:00:00.000Z"),
      finishedAt: new Date("2026-12-21T06:01:30.000Z"),
      errors: [
        {
          source: "JOB_UPSERT",
          message: "postgresql://user:supersecret@db.internal:5432/prod syntax error",
        },
      ],
      sourceStatuses: {
        GREENHOUSE: {
          status: "ERROR",
          count: 0,
          error: "Internal host db.internal connection refused",
        },
      },
    };

    mockDiscoveryRunFindMany.mockImplementationOnce(
      async (args: { select?: Record<string, boolean> }) => [
        applyPrismaSelect(dbRow, args.select),
      ]
    );

    const res = await GET();
    expect(res.status).toBe(200);

    const queryArgs = mockDiscoveryRunFindMany.mock.calls[0]?.[0];
    expect(queryArgs.orderBy).toEqual({ startedAt: "desc" });
    expect(queryArgs.take).toBe(5);
    expect(queryArgs.select).toEqual({
      id: true,
      triggeredBy: true,
      status: true,
      sourcesQueried: true,
      jobsFound: true,
      newJobs: true,
      expiredRemoved: true,
      matchesCreated: true,
      startedAt: true,
      finishedAt: true,
    });
    expect(queryArgs.select).not.toHaveProperty("errors");
    expect(queryArgs.select).not.toHaveProperty("sourceStatuses");

    const raw = await res.text();
    expect(raw).not.toContain("supersecret");
    expect(raw).not.toContain("postgresql://");
    expect(raw).not.toContain("db.internal");
    expect(raw).not.toContain("sourceStatuses");
    expect(raw).not.toContain('"errors"');

    const json = JSON.parse(raw);
    expect(json.publicJobsCount).toBe(42);
    expect(json.latestRun).toEqual({
      id: "run-1",
      triggeredBy: "CRON",
      status: "PARTIAL",
      sourcesQueried: 8,
      jobsFound: 15,
      newJobs: 4,
      expiredRemoved: 1,
      matchesCreated: 12,
      startedAt: "2026-12-21T06:00:00.000Z",
      finishedAt: "2026-12-21T06:01:30.000Z",
    });
    expect(json.recentRuns).toHaveLength(1);
    expect(json.latestRun).not.toHaveProperty("errors");
    expect(json.latestRun).not.toHaveProperty("sourceStatuses");
  });

  it("verifies dashboard page queries discoveryRun.findFirst with an explicit safe projection", () => {
    const dashboardPath = path.join(process.cwd(), "src/app/dashboard/page.tsx");
    const source = readFileSync(dashboardPath, "utf8");
    const match = source.match(/tx\.discoveryRun\.findFirst\(\{[\s\S]*?\}\)/);
    expect(match).not.toBeNull();
    const block = match![0];
    expect(block).toContain("select:");
    expect(block).toContain("status: true");
    expect(block).toContain("newJobs: true");
    expect(block).toContain("finishedAt: true");
    expect(block).not.toContain("errors");
    expect(block).not.toContain("sourceStatuses");
  });
});
