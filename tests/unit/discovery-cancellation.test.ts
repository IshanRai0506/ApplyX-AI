import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchJsonWithRetry } from "@/services/discovery/http";
import {
  greenhouseAdapter,
  smartRecruitersAdapter,
} from "@/services/discovery/adapters/ats-public";
import { remotiveAdapter } from "@/services/discovery/adapters/remotive";
import { arbeitnowAdapter } from "@/services/discovery/adapters/arbeitnow";
import { remoteOkAdapter } from "@/services/discovery/adapters/remoteok";

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("Stage 7F-E3A — HTTP & Adapter Cancellation", () => {
  const origGh = process.env.GREENHOUSE_BOARDS;
  const origSr = process.env.SMARTRECRUITERS_BOARDS;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origGh === undefined) delete process.env.GREENHOUSE_BOARDS;
    else process.env.GREENHOUSE_BOARDS = origGh;
    if (origSr === undefined) delete process.env.SMARTRECRUITERS_BOARDS;
    else process.env.SMARTRECRUITERS_BOARDS = origSr;
  });

  it("does not start fetch when external signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn();

    const res = await fetchJsonWithRetry("https://example.com/api", {
      signal: controller.signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(res).toEqual({
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not start fetch when deadline has already expired", async () => {
    const fetchImpl = vi.fn();

    const res = await fetchJsonWithRetry("https://example.com/api", {
      deadlineAt: Date.now() - 10,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(res).toEqual({
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("distinguishes external cancellation during fetch from timeout, never retries, and removes abort listener", async () => {
    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    let fetchCalls = 0;

    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      fetchCalls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });

    const promise = fetchJsonWithRetry("https://example.com/api", {
      signal: controller.signal,
      maxRetries: 3,
      timeoutMs: 10_000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    controller.abort();
    const res = await promise;

    expect(res).toEqual({
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    });
    expect(fetchCalls).toBe(1);
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it("cancels retry backoff sleep immediately without starting a second fetch", async () => {
    const controller = new AbortController();
    let fetchCalls = 0;

    const fetchImpl = vi.fn(async () => {
      fetchCalls += 1;
      return new Response("Temporary error", { status: 503 });
    });

    const promise = fetchJsonWithRetry("https://example.com/api", {
      signal: controller.signal,
      maxRetries: 2,
      baseDelayMs: 5_000,
      random: () => 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    // Wait briefly until first fetch returns 503 and enters backoff sleep
    for (let i = 0; i < 20 && fetchCalls < 1; i++) {
      await new Promise((r) => setImmediate(r));
    }
    await new Promise((r) => setImmediate(r));

    const start = Date.now();
    controller.abort();
    const res = await promise;
    const elapsed = Date.now() - start;

    expect(res).toEqual({
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    });
    expect(fetchCalls).toBe(1);
    expect(elapsed).toBeLessThan(500);
  });

  it("skips backoff sleep immediately when retry delay exceeds remaining deadline", async () => {
    let fetchCalls = 0;
    const fetchImpl = vi.fn(async () => {
      fetchCalls += 1;
      return new Response("Rate limited", {
        status: 429,
        headers: { "retry-after": "5" },
      });
    });

    const start = Date.now();
    const res = await fetchJsonWithRetry("https://example.com/api", {
      deadlineAt: Date.now() + 200,
      maxRetries: 1,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const elapsed = Date.now() - start;

    expect(res).toEqual({
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    });
    expect(fetchCalls).toBe(1);
    expect(elapsed).toBeLessThan(500);
  });

  it("clamps per-attempt timeout to remaining deadline while preserving TIMEOUT classification for non-external abort", async () => {
    let observedTimeout = false;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          observedTimeout = true;
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });

    const start = Date.now();
    const res = await fetchJsonWithRetry("https://example.com/api", {
      timeoutMs: 10_000,
      deadlineAt: Date.now() + 80,
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const elapsed = Date.now() - start;

    expect(observedTimeout).toBe(true);
    expect(elapsed).toBeLessThan(500);
    // Once deadline has passed, classified as CANCELLED (not retried)
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(["CANCELLED", "TIMEOUT"]).toContain(res.kind);
    }

    // Without deadline/signal, per-attempt timeout returns TIMEOUT and retries normally
    let attempts = 0;
    const timeoutFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      attempts += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    const timeoutRes = await fetchJsonWithRetry("https://example.com/api", {
      timeoutMs: 20,
      maxRetries: 1,
      baseDelayMs: 5,
      random: () => 0,
      fetchImpl: timeoutFetch as unknown as typeof fetch,
    });
    expect(timeoutRes.ok).toBe(false);
    if (!timeoutRes.ok) {
      expect(timeoutRes.kind).toBe("TIMEOUT");
    }
    expect(attempts).toBe(2);
  });

  it("cancels queued ATS boards while preserving completed board results and reporting PARTIAL", async () => {
    process.env.GREENHOUSE_BOARDS = "board1,board2,board3,board4";
    const controller = new AbortController();
    const startedBoards: string[] = [];
    const board1Deferred = makeDeferred<Response>();
    const board2Deferred = makeDeferred<Response>();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      const match = url.match(/boards\/([^/]+)\/jobs/);
      const board = match?.[1] ?? "unknown";
      startedBoards.push(board);

      if (board === "board1") {
        return board1Deferred.promise;
      }

      if (board === "board2") {
        return board2Deferred.promise;
      }

      throw new Error(`Queued board should not have started: ${board}`);
    });

    const runPromise = greenhouseAdapter.fetchJobsWithMeta!({
      signal: controller.signal,
    });

    // Wait for both board1 & board2 (concurrency=2) to enter fetch before aborting
    for (let i = 0; i < 30 && startedBoards.length < 2; i++) {
      await new Promise((r) => setImmediate(r));
    }
    expect(startedBoards).toEqual(["board1", "board2"]);

    // Abort while board1 & board2 are in flight, then let them settle cleanly
    controller.abort();
    board1Deferred.resolve(
      new Response(
        JSON.stringify({
          jobs: [
            {
              id: 101,
              title: "Software Engineer",
              absolute_url: "https://boards.greenhouse.io/board1/jobs/101",
              location: { name: "Bengaluru, India" },
              content: "TypeScript backend role",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    board2Deferred.resolve(
      new Response(JSON.stringify({ jobs: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    const result = await runPromise;

    expect(startedBoards).toEqual(["board1", "board2"]);
    expect(result.status).toBe("PARTIAL");
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]?.sourceId).toBe("board1:101");
    expect(result.boardErrors?.map((e) => ({ board: e.board, kind: e.kind }))).toEqual([
      { board: "board3", kind: "CANCELLED" },
      { board: "board4", kind: "CANCELLED" },
    ]);
  });

  it("stops launching SmartRecruiters detail requests after cancellation, preserves listing summaries, and marks PARTIAL", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "acme";
    const controller = new AbortController();
    const detailCalls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/postings?limit=20")) {
        return new Response(
          JSON.stringify({
            content: Array.from({ length: 6 }, (_, i) => ({
              id: `p-${i + 1}`,
              name: `Engineer ${i + 1}`,
              summary: `Original summary ${i + 1}`,
              location: { city: "Bengaluru", country: "IN" },
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      const idMatch = url.match(/postings\/(p-\d+)$/);
      const id = idMatch?.[1] ?? "unknown";
      detailCalls.push(id);

      // Abort during first detail response so queued items 4..6 are never started
      controller.abort();
      return new Response(
        JSON.stringify({
          jobAd: {
            sections: {
              jobDescription: { text: `<p>Enriched description ${id}</p>` },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    });

    const result = await smartRecruitersAdapter.fetchJobsWithMeta!({
      signal: controller.signal,
    });

    // Concurrency=3 -> only initial wave (<=3) started; queued postings never fetched
    expect(detailCalls.length).toBeLessThanOrEqual(3);
    expect(result.jobs).toHaveLength(6);
    expect(result.status).toBe("PARTIAL");
    expect(result.boardErrors).toEqual([
      expect.objectContaining({ board: "acme", kind: "CANCELLED" }),
    ]);

    // Unfetched posting preserves its original listing summary (no fabricated description)
    expect(result.jobs[5]?.description).toBe("Original summary 6");
  });

  it("forwards pre-aborted context across Remotive, Arbeitnow, and RemoteOK without firing HTTP requests", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const results = await Promise.all([
      remotiveAdapter.fetchJobsWithMeta!({ signal: controller.signal }),
      arbeitnowAdapter.fetchJobsWithMeta!({ signal: controller.signal }),
      remoteOkAdapter.fetchJobsWithMeta!({ signal: controller.signal }),
    ]);

    expect(fetchSpy).not.toHaveBeenCalled();
    for (const res of results) {
      expect(res.status).toBe("ERROR");
      expect(res.jobs).toEqual([]);
    }
  });

  it("swallows custom sleep rejection occurring after abort and removes abort listener", async () => {
    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    const sleepDeferred = makeDeferred<void>();
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    try {
      let fetchCalls = 0;
      const fetchImpl = vi.fn(async () => {
        fetchCalls += 1;
        return new Response("Temporary error", { status: 503 });
      });

      const sleepSpy = vi.fn(() => sleepDeferred.promise);
      const promise = fetchJsonWithRetry("https://example.com/api", {
        signal: controller.signal,
        maxRetries: 2,
        baseDelayMs: 100,
        random: () => 0,
        sleep: sleepSpy,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      for (let i = 0; i < 20 && addSpy.mock.calls.length < 2; i++) {
        await new Promise((r) => setImmediate(r));
      }

      expect(sleepSpy).toHaveBeenCalledTimes(1);
      controller.abort();
      const res = await promise;

      // Reject underlying custom sleep AFTER abort already resolved the race
      sleepDeferred.reject(new Error("late sleep failure"));
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));

      expect(res).toEqual({
        ok: false,
        kind: "CANCELLED",
        message: "Request cancelled",
      });
      expect(fetchCalls).toBe(1);
      // 1 listener for fetch attempt + 1 listener for backoff sleep
      expect(addSpy).toHaveBeenCalledTimes(2);
      expect(removeSpy).toHaveBeenCalledTimes(2);
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("handles synchronous abort inside custom sleep before listener registration", async () => {
    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    const sleepDeferred = makeDeferred<void>();
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    try {
      let fetchCalls = 0;
      const fetchImpl = vi.fn(async () => {
        fetchCalls += 1;
        return new Response("Temporary error", { status: 503 });
      });

      const promise = fetchJsonWithRetry("https://example.com/api", {
        signal: controller.signal,
        maxRetries: 1,
        baseDelayMs: 100,
        random: () => 0,
        sleep: () => {
          controller.abort();
          return sleepDeferred.promise;
        },
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      const res = await promise;
      sleepDeferred.reject(new Error("post-sync-abort rejection"));
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));

      expect(res).toEqual({
        ok: false,
        kind: "CANCELLED",
        message: "Request cancelled",
      });
      expect(fetchCalls).toBe(1);
      // Only the fetch attempt registered an abort listener; sleep skipped registration
      expect(addSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("preserves SmartRecruiters detail cancellation diagnostics when a subsequent board is skipped (PARTIAL)", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "boardA,boardB";
    const controller = new AbortController();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/companies/boardA/postings?limit=20")) {
        return new Response(
          JSON.stringify({
            content: Array.from({ length: 5 }, (_, i) => ({
              id: `a-${i + 1}`,
              name: `Engineer ${i + 1}`,
              summary: `BoardA summary ${i + 1}`,
              location: { city: "Bengaluru", country: "IN" },
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url.includes("/companies/boardA/postings/a-")) {
        const id = url.match(/postings\/(a-\d+)$/)?.[1] ?? "unknown";
        controller.abort();
        return new Response(
          JSON.stringify({
            jobAd: {
              sections: {
                jobDescription: { text: `<p>Enriched ${id}</p>` },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url.includes("/companies/boardB/postings?limit=20")) {
        return new Response("Not Found", { status: 404 });
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await smartRecruitersAdapter.fetchJobsWithMeta!({
      signal: controller.signal,
    });

    expect(result.status).toBe("PARTIAL");
    expect(result.jobs).toHaveLength(5);
    expect(result.jobs[4]?.description).toBe("BoardA summary 5");
    expect(result.boardErrors).toEqual([
      expect.objectContaining({ board: "boardB", kind: "CANCELLED" }),
      expect.objectContaining({ board: "boardA", kind: "CANCELLED" }),
    ]);
  });

  it("preserves SmartRecruiters detail cancellation diagnostics when boardB fails before abort", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "boardB,boardA";
    const controller = new AbortController();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/companies/boardB/postings?limit=20")) {
        return new Response("Not Found", { status: 404 });
      }

      if (url.includes("/companies/boardA/postings?limit=20")) {
        return new Response(
          JSON.stringify({
            content: Array.from({ length: 5 }, (_, i) => ({
              id: `a-${i + 1}`,
              name: `Engineer ${i + 1}`,
              summary: `BoardA summary ${i + 1}`,
              location: { city: "Bengaluru", country: "IN" },
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url.includes("/companies/boardA/postings/a-")) {
        const id = url.match(/postings\/(a-\d+)$/)?.[1] ?? "unknown";
        controller.abort();
        return new Response(
          JSON.stringify({
            jobAd: {
              sections: {
                jobDescription: { text: `<p>Enriched ${id}</p>` },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await smartRecruitersAdapter.fetchJobsWithMeta!({
      signal: controller.signal,
    });

    expect(result.status).toBe("PARTIAL");
    expect(result.jobs).toHaveLength(5);
    expect(result.jobs[4]?.description).toBe("BoardA summary 5");
    expect(result.boardErrors).toEqual([
      expect.objectContaining({ board: "boardB", kind: "HTTP_PERMANENT", status: 404 }),
      expect.objectContaining({ board: "boardA", kind: "CANCELLED" }),
    ]);
    expect(result.error).toContain("boardB: HTTP 404");
    expect(result.error).toContain("boardA: Cancelled before all detail requests completed");
  });

  it("marks SmartRecruiters board PARTIAL when in-flight detail requests are cancelled with 3 or fewer postings", async () => {
    process.env.SMARTRECRUITERS_BOARDS = "smallco";
    const controller = new AbortController();
    const detailCalls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/postings?limit=20")) {
        return new Response(
          JSON.stringify({
            content: [
              { id: "p-1", name: "Engineer 1", summary: "Summary 1", location: { city: "Pune", country: "IN" } },
              { id: "p-2", name: "Engineer 2", summary: "Summary 2", location: { city: "Pune", country: "IN" } },
              { id: "p-3", name: "Engineer 3", summary: "Summary 3", location: { city: "Pune", country: "IN" } },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      const id = url.match(/postings\/(p-\d+)$/)?.[1] ?? "unknown";
      detailCalls.push(id);

      if (id === "p-1") {
        return new Response(
          JSON.stringify({
            jobAd: {
              sections: {
                jobDescription: { text: "<p>Enriched p-1</p>" },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      // Trigger abort once all 3 wave-1 detail requests have started so p-2/p-3 abort in flight
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
        if (detailCalls.length === 3) {
          controller.abort();
        }
      });
    });

    const result = await smartRecruitersAdapter.fetchJobsWithMeta!({
      signal: controller.signal,
    });

    expect(detailCalls).toHaveLength(3);
    expect(result.status).toBe("PARTIAL");
    expect(result.jobs).toHaveLength(3);
    expect(result.jobs[0]?.description).toBe("Enriched p-1");
    expect(result.jobs[1]?.description).toBe("Summary 2");
    expect(result.jobs[2]?.description).toBe("Summary 3");
    expect(result.boardErrors).toEqual([
      expect.objectContaining({ board: "smallco", kind: "CANCELLED" }),
    ]);
  });

  it("classifies deadline expiry during res.json() parsing as CANCELLED", async () => {
    vi.useFakeTimers();
    const baseTime = new Date("2026-12-20T00:00:00.000Z");
    vi.setSystemTime(baseTime);

    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () =>
          new Promise<unknown>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              const err = new Error("Body aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      } as Response;
    });

    const promise = fetchJsonWithRetry("https://example.com/api", {
      timeoutMs: 10_000,
      deadlineAt: baseTime.getTime() + 100,
      maxRetries: 2,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await vi.advanceTimersByTimeAsync(100);
    const res = await promise;

    expect(res).toEqual({
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("preserves genuine malformed JSON as INVALID_JSON without retrying", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response("{not valid json", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const res = await fetchJsonWithRetry("https://example.com/api", {
      deadlineAt: Date.now() + 5_000,
      maxRetries: 2,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(res).toEqual({
      ok: false,
      kind: "INVALID_JSON",
      status: 200,
      message: "Invalid JSON response",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sanitizes raw NETWORK exception messages containing URLs and connection details", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error(
        "connect ECONNREFUSED https://internal.example.com?token=secret-xyz postgresql://app:pw@db.internal:5432/prod"
      );
    });

    const res = await fetchJsonWithRetry("https://example.com/api", {
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(res).toEqual({
      ok: false,
      kind: "NETWORK",
      message: "Network request failed",
    });
    expect(JSON.stringify(res)).not.toContain("internal.example.com");
    expect(JSON.stringify(res)).not.toContain("secret-xyz");
    expect(JSON.stringify(res)).not.toContain("postgresql://");
    expect(JSON.stringify(res)).not.toContain("db.internal");
  });
});
