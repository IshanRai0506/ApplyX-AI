import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma, withUserDb, withUserDbFenced } from "@/lib/prisma";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";

describe("withUserDbFenced — row-lock ordering and transaction reuse", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs beforeRoleSwitch before SET LOCAL ROLE authenticated on the same tx client and holds through callback", async () => {
    const events: string[] = [];
    const seenTxs: unknown[] = [];

    const mockTx = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
        const sql = strings.join("?").replace(/\s+/g, " ").trim();
        if (sql.includes("set_config('role', 'authenticated', true)")) {
          events.push("set_local_role");
          seenTxs.push(mockTx);
        }
        return [];
      }),
    };

    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: typeof mockTx) => Promise<unknown>) => {
        events.push("tx_begin");
        const result = await fn(mockTx);
        events.push("tx_commit");
        return result;
      }) as never
    );

    const out = await withUserDbFenced(
      TEST_USER_ID,
      async (tx) => {
        events.push("before_role_switch_fence");
        seenTxs.push(tx);
      },
      async (tx) => {
        events.push("protected_callback_start");
        seenTxs.push(tx);
        await Promise.resolve();
        events.push("protected_callback_end");
        return "ok";
      }
    );

    expect(out).toBe("ok");
    expect(events).toEqual([
      "tx_begin",
      "before_role_switch_fence",
      "set_local_role",
      "protected_callback_start",
      "protected_callback_end",
      "tx_commit",
    ]);
    // All steps executed on the exact same transaction client so the row lock
    // stays held until commit.
    expect(seenTxs).toHaveLength(3);
    expect(seenTxs[0]).toBe(mockTx);
    expect(seenTxs[1]).toBe(mockTx);
    expect(seenTxs[2]).toBe(mockTx);
  });

  it("aborts before SET LOCAL ROLE and protected callback when fence throws", async () => {
    const setRoleSpy = vi.fn(async () => []);
    const callbackSpy = vi.fn(async () => "should-not-run");
    const mockTx = { $queryRaw: setRoleSpy };

    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)) as never
    );

    await expect(
      withUserDbFenced(
        TEST_USER_ID,
        async () => {
          throw new Error("lease lost");
        },
        callbackSpy
      )
    ).rejects.toThrow("lease lost");

    expect(setRoleSpy).not.toHaveBeenCalled();
    expect(callbackSpy).not.toHaveBeenCalled();
  });

  it("preserves existing withUserDb behavior without any precondition hook", async () => {
    const events: string[] = [];
    const mockTx = {
      $queryRaw: vi.fn(async () => {
        events.push("set_local_role");
        return [];
      }),
    };

    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)) as never
    );

    const out = await withUserDb(TEST_USER_ID, async (tx) => {
      expect(tx).toBe(mockTx);
      events.push("callback");
      return 42;
    });

    expect(out).toBe(42);
    expect(events).toEqual(["set_local_role", "callback"]);
  });
});
