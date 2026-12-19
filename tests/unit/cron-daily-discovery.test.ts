import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockRunWorldwideDiscovery = vi.hoisted(() => vi.fn());
const mockGetEnv = vi.hoisted(() => vi.fn());

vi.mock("@/services/discovery/engine", () => ({
  runWorldwideDiscovery: mockRunWorldwideDiscovery,
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    getEnv: mockGetEnv,
  };
});

import { GET } from "@/app/api/cron/daily-discovery/route";

describe("Stage 7E-F1 — daily-discovery CRON_SECRET constant-time auth", () => {
  const origCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.CRON_SECRET;
    mockGetEnv.mockReturnValue({ CRON_SECRET: "" });
  });

  afterEach(() => {
    if (origCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = origCronSecret;
    }
  });

  it("returns 503 when CRON_SECRET is missing or placeholder", async () => {
    const res = await GET(new NextRequest("http://localhost/api/cron/daily-discovery"));
    expect(res.status).toBe(503);
    expect(mockRunWorldwideDiscovery).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header is missing, wrong, or differs in length", async () => {
    process.env.CRON_SECRET = "test-cron-secret-value-123456";

    const missing = await GET(new NextRequest("http://localhost/api/cron/daily-discovery"));
    expect(missing.status).toBe(401);

    const short = await GET(
      new NextRequest("http://localhost/api/cron/daily-discovery", {
        headers: { authorization: "Bearer wrong" },
      })
    );
    expect(short.status).toBe(401);

    const long = await GET(
      new NextRequest("http://localhost/api/cron/daily-discovery", {
        headers: { authorization: "Bearer test-cron-secret-value-123456-extra-padding" },
      })
    );
    expect(long.status).toBe(401);

    expect(mockRunWorldwideDiscovery).not.toHaveBeenCalled();
  });

  it("returns 200 and runs cron discovery when Authorization matches exactly", async () => {
    process.env.CRON_SECRET = "test-cron-secret-value-123456";
    mockRunWorldwideDiscovery.mockResolvedValueOnce({
      runId: "run-1",
      status: "COMPLETED",
      jobsFound: 10,
      newJobs: 2,
    });

    const res = await GET(
      new NextRequest("http://localhost/api/cron/daily-discovery", {
        headers: { authorization: "Bearer test-cron-secret-value-123456" },
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.summary.runId).toBe("run-1");
    expect(mockRunWorldwideDiscovery).toHaveBeenCalledWith({ triggeredBy: "CRON" });
  });
});
