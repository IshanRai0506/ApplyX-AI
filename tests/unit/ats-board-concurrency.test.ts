import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ashbyAdapter,
  greenhouseAdapter,
  leverAdapter,
  smartRecruitersAdapter,
  workableAdapter,
} from "@/services/discovery/adapters/ats-public";

const ENV_KEYS = [
  "GREENHOUSE_BOARDS",
  "LEVER_BOARDS",
  "ASHBY_BOARDS",
  "WORKABLE_BOARDS",
  "SMARTRECRUITERS_BOARDS",
] as const;

let savedEnv: Record<string, string | undefined> = {};

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function flushMicrotasks(count = 20) {
  for (let i = 0; i < count; i++) {
    await Promise.resolve();
  }
}

async function waitForStartCount(startOrder: string[], expected: number) {
  for (let i = 0; i < 50 && startOrder.length < expected; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

describe("Stage 7F-B — Bounded ATS Board Concurrency & HTTP Efficiency", () => {
  it("overlaps Greenhouse board requests with strict max concurrency of 2 and preserves configured order regardless of completion order", async () => {
    process.env.GREENHOUSE_BOARDS = "b1,b2,b3,b4,b5";

    const deferreds = new Map<string, Deferred<Response>>();
    const startOrder: string[] = [];
    let active = 0;
    let maxActive = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      const match = url.match(/\/boards\/([^/]+)\/jobs/);
      const board = match?.[1] ?? url;
      startOrder.push(board);
      active += 1;
      maxActive = Math.max(maxActive, active);

      const d = createDeferred<Response>();
      deferreds.set(board, d);
      try {
        return await d.promise;
      } finally {
        active -= 1;
      }
    });

    const runPromise = greenhouseAdapter.fetchJobsWithMeta!();
    await flushMicrotasks();

    // Exactly two boards started initially (proves overlap AND strict cap of 2)
    expect(startOrder).toEqual(["b1", "b2"]);
    expect(active).toBe(2);
    expect(maxActive).toBe(2);

    // Resolve b2 BEFORE b1
    deferreds.get("b2")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 2,
            title: "Engineer b2",
            location: { name: "Bengaluru, India" },
            absolute_url: "https://boards.greenhouse.io/b2/jobs/2",
          },
        ],
      })
    );
    await waitForStartCount(startOrder, 3);
    expect(startOrder).toEqual(["b1", "b2", "b3"]);
    expect(maxActive).toBe(2);

    // Resolve b3 BEFORE b1
    deferreds.get("b3")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 3,
            title: "Engineer b3",
            location: { name: "Pune, India" },
            absolute_url: "https://boards.greenhouse.io/b3/jobs/3",
          },
        ],
      })
    );
    await waitForStartCount(startOrder, 4);
    expect(startOrder).toEqual(["b1", "b2", "b3", "b4"]);
    expect(maxActive).toBe(2);

    // Resolve b1, then b5, then b4
    deferreds.get("b1")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 1,
            title: "Engineer b1",
            location: { name: "Hyderabad, India" },
            absolute_url: "https://boards.greenhouse.io/b1/jobs/1",
          },
        ],
      })
    );
    await waitForStartCount(startOrder, 5);
    expect(startOrder).toEqual(["b1", "b2", "b3", "b4", "b5"]);

    deferreds.get("b5")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 5,
            title: "Engineer b5",
            location: { name: "Mumbai, India" },
            absolute_url: "https://boards.greenhouse.io/b5/jobs/5",
          },
        ],
      })
    );
    deferreds.get("b4")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 4,
            title: "Engineer b4",
            location: { name: "Chennai, India" },
            absolute_url: "https://boards.greenhouse.io/b4/jobs/4",
          },
        ],
      })
    );

    const res = await runPromise;
    expect(maxActive).toBe(2);
    expect(res.status).toBe("OK");
    expect(res.jobs.map((j) => j.sourceId)).toEqual([
      "b1:1",
      "b2:2",
      "b3:3",
      "b4:4",
      "b5:5",
    ]);
  });

  it("isolates per-board failures, retains healthy jobs, and preserves configured diagnostic order", async () => {
    process.env.GREENHOUSE_BOARDS = "fail1,ok1,fail2,ok2";

    const deferreds = new Map<string, Deferred<Response>>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      const board = url.match(/\/boards\/([^/]+)\/jobs/)?.[1] ?? url;
      const d = createDeferred<Response>();
      deferreds.set(board, d);
      return d.promise;
    });

    const runPromise = greenhouseAdapter.fetchJobsWithMeta!();
    await flushMicrotasks();

    // Fail fail1 with 404 (permanent, no retry) and resolve ok1 later
    deferreds.get("fail1")!.resolve(new Response("Not Found", { status: 404 }));
    await flushMicrotasks();

    // Fail fail2 with 404 before ok1 resolves
    deferreds.get("fail2")!.resolve(new Response("Not Found", { status: 404 }));
    await flushMicrotasks();

    // Resolve ok2 BEFORE ok1
    deferreds.get("ok2")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 20,
            title: "SDE ok2",
            location: { name: "Bengaluru, India" },
            absolute_url: "https://boards.greenhouse.io/ok2/jobs/20",
          },
        ],
      })
    );
    deferreds.get("ok1")!.resolve(
      jsonResponse({
        jobs: [
          {
            id: 10,
            title: "SDE ok1",
            location: { name: "Pune, India" },
            absolute_url: "https://boards.greenhouse.io/ok1/jobs/10",
          },
        ],
      })
    );

    const res = await runPromise;
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs.map((j) => j.sourceId)).toEqual(["ok1:10", "ok2:20"]);
    expect(res.boardErrors?.map((e) => e.board)).toEqual(["fail1", "fail2"]);
    expect(res.boardErrors?.every((e) => e.status === 404)).toBe(true);
    expect(res.error).toContain("fail1: HTTP 404");
    expect(res.error).toContain("fail2: HTTP 404");
  });

  it("handles retry on transient HTTP 503 alongside a sibling board timing out without blocking", async () => {
    vi.useFakeTimers();
    process.env.GREENHOUSE_BOARDS = "retryboard,timeoutboard";

    let retryAttempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/retryboard/")) {
        retryAttempts += 1;
        if (retryAttempts === 1) {
          return new Response("Service Unavailable", {
            status: 503,
            headers: { "retry-after": "0" },
          });
        }
        return jsonResponse({
          jobs: [
            {
              id: 77,
              title: "Recovered Engineer",
              location: { name: "Bengaluru, India" },
              absolute_url: "https://boards.greenhouse.io/retryboard/jobs/77",
            },
          ],
        });
      }
      const abortErr = new Error("Request aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    });

    const runPromise = greenhouseAdapter.fetchJobsWithMeta!();
    await vi.runAllTimersAsync();
    const res = await runPromise;

    expect(retryAttempts).toBe(2);
    expect(res.status).toBe("PARTIAL");
    expect(res.jobs.map((j) => j.sourceId)).toEqual(["retryboard:77"]);
    expect(res.boardErrors).toHaveLength(1);
    expect(res.boardErrors?.[0]).toMatchObject({
      board: "timeoutboard",
      kind: "TIMEOUT",
    });
  });

  it("preserves prioritizeAndCapJobs and 20-job per-board cap across concurrent boards", async () => {
    process.env.GREENHOUSE_BOARDS = "cap1,cap2";

    const buildBoardJobs = (board: string, indiaId: number) => [
      ...Array.from({ length: 24 }, (_, i) => ({
        id: i + 1,
        title: `US Role ${i + 1}`,
        location: { name: "New York, NY" },
        absolute_url: `https://boards.greenhouse.io/${board}/jobs/${i + 1}`,
      })),
      {
        id: indiaId,
        title: "Graduate Engineer Trainee",
        location: { name: "Bengaluru, India" },
        absolute_url: `https://boards.greenhouse.io/${board}/jobs/${indiaId}`,
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/cap1/")) return jsonResponse({ jobs: buildBoardJobs("cap1", 901) });
      return jsonResponse({ jobs: buildBoardJobs("cap2", 902) });
    });

    const res = await greenhouseAdapter.fetchJobsWithMeta!();
    expect(res.status).toBe("OK");
    expect(res.jobs).toHaveLength(40);
    expect(res.jobs[0]?.sourceId).toBe("cap1:901");
    expect(res.jobs[20]?.sourceId).toBe("cap2:902");
  });

  it("applies bounded concurrency of 2 across Lever, Ashby, and Workable while keeping SmartRecruiters board concurrency at 1", async () => {
    const measureAdapterMaxActive = async (
      run: () => Promise<unknown>,
      boards: string[],
      matchBoard: (url: string) => string,
      makeResponse: (board: string) => Response
    ) => {
      const deferreds = new Map<string, Deferred<Response>>();
      let active = 0;
      let maxActive = 0;

      const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const board = matchBoard(String(input));
        active += 1;
        maxActive = Math.max(maxActive, active);
        const d = createDeferred<Response>();
        deferreds.set(board, d);
        try {
          return await d.promise;
        } finally {
          active -= 1;
        }
      });

      const promise = run();
      await flushMicrotasks();

      // Resolve in waves until all boards complete
      while (deferreds.size < boards.length) {
        for (const [b, d] of deferreds) {
          d.resolve(makeResponse(b));
        }
        await flushMicrotasks();
      }
      for (const [b, d] of deferreds) {
        d.resolve(makeResponse(b));
      }
      await promise;
      spy.mockRestore();
      return maxActive;
    };

    process.env.LEVER_BOARDS = "l1,l2,l3";
    const leverMax = await measureAdapterMaxActive(
      () => leverAdapter.fetchJobsWithMeta!(),
      ["l1", "l2", "l3"],
      (url) => url.match(/\/postings\/([^?]+)/)?.[1] ?? url,
      () => jsonResponse([])
    );
    expect(leverMax).toBe(2);

    process.env.ASHBY_BOARDS = "a1,a2,a3";
    const ashbyMax = await measureAdapterMaxActive(
      () => ashbyAdapter.fetchJobsWithMeta!(),
      ["a1", "a2", "a3"],
      (url) => url.match(/\/job-board\/([^?]+)/)?.[1] ?? url,
      () => jsonResponse({ jobs: [] })
    );
    expect(ashbyMax).toBe(2);

    process.env.WORKABLE_BOARDS = "w1,w2,w3";
    const workableMax = await measureAdapterMaxActive(
      () => workableAdapter.fetchJobsWithMeta!(),
      ["w1", "w2", "w3"],
      (url) => url.match(/\/accounts\/([^?]+)/)?.[1] ?? url,
      () => jsonResponse({ jobs: [] })
    );
    expect(workableMax).toBe(2);

    process.env.SMARTRECRUITERS_BOARDS = "s1,s2,s3";
    const srMax = await measureAdapterMaxActive(
      () => smartRecruitersAdapter.fetchJobsWithMeta!(),
      ["s1", "s2", "s3"],
      (url) => url.match(/\/companies\/([^/]+)/)?.[1] ?? url,
      () => jsonResponse({ content: [] })
    );
    expect(srMax).toBe(1);
  });

  it("preserves UNCONFIGURED for empty board config and ERROR when all boards fail", async () => {
    process.env.WORKABLE_BOARDS = "";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const unconfigured = await workableAdapter.fetchJobsWithMeta!();
    expect(unconfigured).toEqual({ jobs: [], status: "UNCONFIGURED" });
    expect(fetchSpy).not.toHaveBeenCalled();

    process.env.WORKABLE_BOARDS = "bad1,bad2";
    fetchSpy.mockImplementation(async () => new Response("Not Found", { status: 404 }));
    const allErr = await workableAdapter.fetchJobsWithMeta!();
    expect(allErr.status).toBe("ERROR");
    expect(allErr.jobs).toEqual([]);
    expect(allErr.boardErrors?.map((e) => e.board)).toEqual(["bad1", "bad2"]);
  });
});
