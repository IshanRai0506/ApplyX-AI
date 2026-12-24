import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CURATED_ATS_BOARDS,
  getConfiguredBoards,
} from "@/services/discovery/boards";
import {
  greenhouseAdapter,
  smartRecruitersAdapter,
} from "@/services/discovery/adapters/ats-public";

describe("Stage 7D-D — Curated ATS Board Registry (getConfiguredBoards)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GREENHOUSE_BOARDS;
    delete process.env.SMARTRECRUITERS_BOARDS;
  });

  it("returns curated defaults for greenhouse, lever, ashby, workable, and smartrecruiters when envValue is undefined", () => {
    expect(getConfiguredBoards("greenhouse", undefined)).toEqual([
      "groww",
      "razorpaysoftwareprivatelimited",
      "enterpret",
      "scopely",
      "mongodb",
      "zscaler",
      "databricks",
      "stripe",
      "rubrik",
      "druva",
    ]);
    expect(getConfiguredBoards("lever", undefined)).toEqual([
      "meesho",
      "cred",
      "paytm",
      "hevodata",
      "zeta",
    ]);
    expect(getConfiguredBoards("ashby", undefined)).toEqual(["aiprise", "commure"]);
    expect(getConfiguredBoards("workable", undefined)).toEqual([
      "apna",
      "youtrip",
      "fortanix",
    ]);
    expect(getConfiguredBoards("smartrecruiters", undefined)).toEqual(["Freshworks"]);
    expect(CURATED_ATS_BOARDS.smartrecruiters).toEqual(["Freshworks"]);
  });

  it("replaces curated defaults when explicit comma-separated env identifiers are provided", () => {
    expect(getConfiguredBoards("greenhouse", "custom-a,custom-b")).toEqual([
      "custom-a",
      "custom-b",
    ]);
    expect(getConfiguredBoards("smartrecruiters", "sr-company")).toEqual(["sr-company"]);
  });

  it("disables the provider when explicit empty string or whitespace-only string is provided", () => {
    expect(getConfiguredBoards("greenhouse", "")).toEqual([]);
    expect(getConfiguredBoards("lever", "   ")).toEqual([]);
    expect(getConfiguredBoards("ashby", "")).toEqual([]);
    expect(getConfiguredBoards("workable", "")).toEqual([]);
    expect(getConfiguredBoards("smartrecruiters", "")).toEqual([]);
  });

  it("trims whitespace, deduplicates preserving first-seen order, and rejects invalid identifiers", () => {
    expect(
      getConfiguredBoards(
        "greenhouse",
        " groww , ../bad , razorpay_1 , groww , bad/slash , enterpret , http://evil.com , razorpay_1 "
      )
    ).toEqual(["groww", "razorpay_1", "enterpret"]);
  });

  it("does not mutate process.env when resolving boards", () => {
    const before = { ...process.env };
    getConfiguredBoards("greenhouse", "a,b");
    getConfiguredBoards("lever", undefined);
    getConfiguredBoards("workable", "");
    expect(process.env.GREENHOUSE_BOARDS).toBe(before.GREENHOUSE_BOARDS);
    expect(process.env.LEVER_BOARDS).toBe(before.LEVER_BOARDS);
    expect(process.env.WORKABLE_BOARDS).toBe(before.WORKABLE_BOARDS);
  });

  it("integrates with greenhouseAdapter and smartRecruitersAdapter curated defaults when unset", async () => {
    delete process.env.GREENHOUSE_BOARDS;
    delete process.env.SMARTRECRUITERS_BOARDS;

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requestedUrls.push(url);
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      })
    );

    const ghRes = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(ghRes).toEqual({ jobs: [], status: "OK" });
    expect(requestedUrls).toEqual([
      "https://boards-api.greenhouse.io/v1/boards/groww/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/razorpaysoftwareprivatelimited/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/enterpret/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/scopely/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/mongodb/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/zscaler/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/databricks/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/rubrik/jobs?content=true",
      "https://boards-api.greenhouse.io/v1/boards/druva/jobs?content=true",
    ]);

    const srRes = await smartRecruitersAdapter.fetchJobsWithMeta!();
    expect(srRes).toEqual({ jobs: [], status: "OK" });
    expect(requestedUrls.at(-1)).toBe(
      "https://api.smartrecruiters.com/v1/companies/Freshworks/postings?limit=20"
    );
  });
});
