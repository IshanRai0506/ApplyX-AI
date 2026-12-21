import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const ALLOWED_PORTS = new Set(["54329", "65439"]);
const ALLOWED_QUERY_PARAMS = new Set([
  "schema",
  "pgbouncer",
  "connection_limit",
  "pool_timeout",
  "connect_timeout",
]);
const EXPECTED_DB = "/applyx_lock_test";
const EXPECTED_USER = "applyx_test";

function assertSafeLocalTestUrl(rawUrl: string | undefined, label: string): string {
  if (!rawUrl) {
    throw new Error(
      `${label} is required. Refusing to fall back to DATABASE_URL or DIRECT_URL.`
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(`${label} must use postgresql:// or postgres:// protocol.`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host.includes("supabase") || !ALLOWED_HOSTS.has(host)) {
    throw new Error(`${label} rejected: host must be loopback only.`);
  }
  if (!ALLOWED_PORTS.has(parsed.port)) {
    throw new Error(`${label} rejected: port must be 54329 or 65439.`);
  }
  if (parsed.pathname !== EXPECTED_DB) {
    throw new Error(`${label} rejected: database must be strictly ${EXPECTED_DB}.`);
  }
  if (decodeURIComponent(parsed.username) !== EXPECTED_USER) {
    throw new Error(`${label} rejected: user must be strictly ${EXPECTED_USER}.`);
  }
  if (!parsed.password) {
    throw new Error(`${label} rejected: password is required.`);
  }
  for (const key of parsed.searchParams.keys()) {
    if (!ALLOWED_QUERY_PARAMS.has(key)) {
      throw new Error(`${label} rejected: disallowed query parameter '${key}'.`);
    }
  }
  const schemaParam = parsed.searchParams.get("schema");
  if (schemaParam !== null && schemaParam !== "public") {
    throw new Error(`${label} rejected: schema must be 'public'.`);
  }
  return rawUrl;
}

const optIn = process.env.ALLOW_DB_INTEGRATION_TESTS === "true";
const rawTestUrl = process.env.DISCOVERY_LOCK_TEST_DATABASE_URL;
const rawDirectUrl = process.env.DISCOVERY_LOCK_TEST_DIRECT_URL;

const shouldRun = optIn && Boolean(rawTestUrl);

describe.skipIf(!shouldRun)(
  "Stage 7F-E7 — Atomic Discovery Lock PostgreSQL Integration Suite (Isolated Local DB)",
  () => {
    let testUrl: string;
    let directUrl: string;
    let clientA: PrismaClient;
    let clientB: PrismaClient;
    let directClient: PrismaClient;

    let lockMod: typeof import("@/services/discovery/lock");
    let prismaMod: typeof import("@/lib/prisma");

    const createdLockKeys = new Set<string>();
    const createdRunIds = new Set<string>();
    const createdJobIds = new Set<string>();
    const createdUserIds = new Set<string>();

    const makeLockKey = () => {
      const key = `__e7_lock_test_${randomUUID()}`;
      createdLockKeys.add(key);
      return key;
    };

    const makeConfig = (lockKey: string, leaseDurationMs = 10_000) =>
      lockMod.resolveDiscoveryLockConfig({
        lockKey,
        leaseDurationMs,
        heartbeatIntervalMs: Math.max(500, Math.floor(leaseDurationMs / 3)),
        leaseSafetyMarginMs: Math.max(100, Math.floor(leaseDurationMs / 10)),
      });

    beforeAll(async () => {
      testUrl = assertSafeLocalTestUrl(
        rawTestUrl,
        "DISCOVERY_LOCK_TEST_DATABASE_URL"
      );
      directUrl = rawDirectUrl
        ? assertSafeLocalTestUrl(rawDirectUrl, "DISCOVERY_LOCK_TEST_DIRECT_URL")
        : testUrl;

      // Override env strictly to the validated isolated local test target
      // before dynamically importing @/lib/prisma or @/services/discovery/lock.
      process.env.DATABASE_URL = testUrl;
      process.env.DIRECT_URL = directUrl;

      prismaMod = await import("@/lib/prisma");
      lockMod = await import("@/services/discovery/lock");

      clientA = new PrismaClient({ datasources: { db: { url: testUrl } } });
      clientB = new PrismaClient({ datasources: { db: { url: testUrl } } });
      directClient = new PrismaClient({ datasources: { db: { url: directUrl } } });
    });

    afterAll(async () => {
      if (!directClient) return;
      try {
        if (createdUserIds.size > 0) {
          const userIds = Array.from(createdUserIds);
          await directClient.jobMatch.deleteMany({
            where: { userId: { in: userIds } },
          });
          await directClient.notification.deleteMany({
            where: { userId: { in: userIds } },
          });
        }
        if (createdJobIds.size > 0) {
          await directClient.job.deleteMany({
            where: { id: { in: Array.from(createdJobIds) } },
          });
        }
        if (createdLockKeys.size > 0) {
          for (const key of createdLockKeys) {
            await directClient.$executeRaw`
              DELETE FROM public.discovery_locks WHERE "lockKey" = ${key}
            `;
          }
        }
        if (createdRunIds.size > 0) {
          await directClient.discoveryRun.deleteMany({
            where: { id: { in: Array.from(createdRunIds) } },
          });
        }
      } finally {
        await clientA?.$disconnect();
        await clientB?.$disconnect();
        await directClient?.$disconnect();
        await prismaMod?.prisma.$disconnect();
      }
    });

    it("1. serializes two concurrent acquireDiscoveryLock calls so exactly one succeeds", async () => {
      const lockKey = makeLockKey();
      const config = makeConfig(lockKey);

      const results = await Promise.allSettled([
        lockMod.acquireDiscoveryLock({
          triggeredBy: "CRON",
          sourcesQueried: 8,
          config,
        }),
        lockMod.acquireDiscoveryLock({
          triggeredBy: "MANUAL",
          sourcesQueried: 8,
          config,
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        lockMod.DiscoveryAlreadyRunningError
      );

      const winner = (fulfilled[0] as PromiseFulfilledResult<
        Awaited<ReturnType<typeof lockMod.acquireDiscoveryLock>>
      >).value;
      createdRunIds.add(winner.runId);

      await lockMod.finalizeAndReleaseDiscoveryLock(winner, {
        status: "COMPLETED",
      });
    });

    it("2. handles simultaneous stale-lease takeover and marks displaced run FAILED once", async () => {
      const lockKey = makeLockKey();
      const config = makeConfig(lockKey);

      const staleRun = await directClient.discoveryRun.create({
        data: { triggeredBy: "CRON", status: "RUNNING", sourcesQueried: 8 },
      });
      createdRunIds.add(staleRun.id);

      await directClient.$executeRaw`
        INSERT INTO public.discovery_locks ("lockKey", "ownerToken", "runId", "acquiredAt", "heartbeatAt", "leaseExpiresAt", "updatedAt")
        VALUES (${lockKey}, 'stale-owner', ${staleRun.id}::uuid, clock_timestamp() - interval '10 minutes', clock_timestamp() - interval '10 minutes', clock_timestamp() - interval '1 minute', clock_timestamp())
      `;

      const results = await Promise.allSettled([
        lockMod.acquireDiscoveryLock({ triggeredBy: "CRON", sourcesQueried: 8, config }),
        lockMod.acquireDiscoveryLock({ triggeredBy: "MANUAL", sourcesQueried: 8, config }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        lockMod.DiscoveryAlreadyRunningError
      );

      const winner = (fulfilled[0] as PromiseFulfilledResult<
        Awaited<ReturnType<typeof lockMod.acquireDiscoveryLock>>
      >).value;
      createdRunIds.add(winner.runId);

      const displaced = await directClient.discoveryRun.findUnique({
        where: { id: staleRun.id },
        select: { status: true, errors: true, finishedAt: true },
      });
      expect(displaced?.status).toBe("FAILED");
      expect(displaced?.finishedAt).not.toBeNull();
      expect(Array.isArray(displaced?.errors)).toBe(true);
      expect(displaced?.errors).toHaveLength(1);

      await lockMod.finalizeAndReleaseDiscoveryLock(winner, { status: "COMPLETED" });
    });

    it("3. FOR SHARE fence blocks concurrent FOR UPDATE until committed", async () => {
      const lockKey = makeLockKey();
      const config = makeConfig(lockKey);
      const lease = await lockMod.acquireDiscoveryLock({
        triggeredBy: "CRON",
        sourcesQueried: 8,
        config,
      });
      createdRunIds.add(lease.runId);

      let releaseShare!: () => void;
      const shareGate = new Promise<void>((res) => {
        releaseShare = res;
      });
      let shareAcquired!: () => void;
      const shareReady = new Promise<void>((res) => {
        shareAcquired = res;
      });

      const sharePromise = lockMod.runFencedDbWrite(lease, async () => {
        shareAcquired();
        await shareGate;
      });

      await Promise.race([
        shareReady,
        sharePromise.then(() => {
          throw new Error("runFencedDbWrite exited before entering barrier");
        }),
      ]);
      const start = Date.now();
      const timer = setTimeout(() => releaseShare(), 350);

      try {
        await clientB.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT "lockKey"
            FROM public.discovery_locks
            WHERE "lockKey" = ${lockKey}
            FOR UPDATE
          `;
        });
        const elapsedMs = Date.now() - start;
        await sharePromise;
        expect(elapsedMs).toBeGreaterThanOrEqual(250);
      } finally {
        clearTimeout(timer);
        releaseShare();
        await sharePromise.catch(() => undefined);
        await lockMod.finalizeAndReleaseDiscoveryLock(lease, { status: "COMPLETED" });
      }
    });

    it("4. withUserDbFenced retains FOR SHARE across role switch, callback, and commit with user isolation", async () => {
      const lockKey = makeLockKey();
      const config = makeConfig(lockKey);
      const lease = await lockMod.acquireDiscoveryLock({
        triggeredBy: "MANUAL",
        sourcesQueried: 8,
        config,
      });
      createdRunIds.add(lease.runId);

      const userA = randomUUID();
      const userB = randomUUID();
      createdUserIds.add(userA);
      createdUserIds.add(userB);

      let releaseCallback!: () => void;
      const callbackGate = new Promise<void>((res) => {
        releaseCallback = res;
      });
      let insideCallback!: () => void;
      const callbackEntered = new Promise<void>((res) => {
        insideCallback = res;
      });

      const fencedPromise = prismaMod.withUserDbFenced(
        userA,
        async (tx) => {
          await lockMod.assertLockOwnership(tx, {
            lockKey: lease.lockKey,
            ownerToken: lease.ownerToken,
            runId: lease.runId,
            mode: "FOR SHARE",
          });
        },
        async (tx) => {
          const roleRows = await tx.$queryRaw<Array<{ usr: string }>>`
            SELECT current_user AS usr
          `;
          expect(roleRows[0]?.usr).toBe("authenticated");
          await tx.notification.create({
            data: { userId: userA, title: "Fence Test", message: "Isolated row" },
          });
          insideCallback();
          await callbackGate;
        }
      );

      await Promise.race([
        callbackEntered,
        fencedPromise.then(() => {
          throw new Error("withUserDbFenced exited before entering barrier");
        }),
      ]);
      const waitStart = Date.now();
      const timer = setTimeout(() => releaseCallback(), 350);

      try {
        await clientB.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT "lockKey" FROM public.discovery_locks
            WHERE "lockKey" = ${lockKey}
            FOR UPDATE
          `;
        });
        expect(Date.now() - waitStart).toBeGreaterThanOrEqual(250);
        await fencedPromise;

        const userBRows = await prismaMod.withUserDb(userB, (tx) =>
          tx.notification.findMany({ where: { userId: userA } })
        );
        expect(userBRows).toHaveLength(0);
      } finally {
        clearTimeout(timer);
        releaseCallback();
        await fencedPromise.catch(() => undefined);
        await lockMod.finalizeAndReleaseDiscoveryLock(lease, { status: "COMPLETED" });
      }
    });

    it("5. handles heartbeat renewal concurrently with shared-lock holders without deadlock", async () => {
      const lockKey = makeLockKey();
      const config = makeConfig(lockKey, 15_000);
      const lease = await lockMod.acquireDiscoveryLock({
        triggeredBy: "CRON",
        sourcesQueried: 8,
        config,
      });
      createdRunIds.add(lease.runId);

      const initialExpiry = lease.pgLeaseExpiresAtMs;
      const [renewRes] = await Promise.all([
        lockMod.renewDiscoveryLock(lease),
        lockMod.runFencedDbWrite(lease, async (tx) => {
          await tx.$executeRaw`SELECT pg_sleep(0.15)`;
        }),
      ]);

      expect(renewRes.pgLeaseExpiresAtMs).toBeGreaterThanOrEqual(initialExpiry);
      await lockMod.finalizeAndReleaseDiscoveryLock(lease, { status: "COMPLETED" });
    });

    it("6. rejects old owner on renew, fenced writes, and finalization after takeover", async () => {
      const lockKey = makeLockKey();
      const config = makeConfig(lockKey);
      const ownerA = await lockMod.acquireDiscoveryLock({
        triggeredBy: "CRON",
        sourcesQueried: 8,
        config,
      });
      createdRunIds.add(ownerA.runId);

      await directClient.$executeRaw`
        UPDATE public.discovery_locks
        SET "leaseExpiresAt" = clock_timestamp() - interval '5 seconds'
        WHERE "lockKey" = ${lockKey}
      `;

      const ownerB = await lockMod.acquireDiscoveryLock({
        triggeredBy: "MANUAL",
        sourcesQueried: 8,
        config,
      });
      createdRunIds.add(ownerB.runId);

      await expect(lockMod.renewDiscoveryLock(ownerA)).rejects.toBeInstanceOf(
        lockMod.DiscoveryLeaseLostError
      );
      await expect(
        lockMod.runFencedDbWrite(ownerA, async () => "should-not-run")
      ).rejects.toBeInstanceOf(lockMod.DiscoveryLeaseLostError);
      const userId = randomUUID();
      createdUserIds.add(userId);
      await expect(
        prismaMod.withUserDbFenced(
          userId,
          async (tx) => {
            await lockMod.assertLockOwnership(tx, {
              lockKey: ownerA.lockKey,
              ownerToken: ownerA.ownerToken,
              runId: ownerA.runId,
              mode: "FOR SHARE",
            });
          },
          async () => "should-not-run"
        )
      ).rejects.toBeInstanceOf(lockMod.DiscoveryLeaseLostError);
      await expect(
        lockMod.finalizeAndReleaseDiscoveryLock(ownerA, { status: "COMPLETED" })
      ).rejects.toBeInstanceOf(lockMod.DiscoveryLeaseLostError);

      await lockMod.finalizeAndReleaseDiscoveryLock(ownerB, { status: "COMPLETED" });
    });

    it("7. denies authenticated role SELECT/INSERT/UPDATE/DELETE on public.discovery_locks", async () => {
      const lockKey = makeLockKey();

      for (const op of ["SELECT", "INSERT", "UPDATE", "DELETE"] as const) {
        await expect(
          clientA.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT set_config('role', 'authenticated', true)`;
            if (op === "SELECT") {
              await tx.$queryRaw`SELECT * FROM public.discovery_locks WHERE "lockKey" = ${lockKey}`;
            } else if (op === "INSERT") {
              await tx.$executeRaw`INSERT INTO public.discovery_locks ("lockKey", "updatedAt") VALUES (${lockKey}, clock_timestamp())`;
            } else if (op === "UPDATE") {
              await tx.$executeRaw`UPDATE public.discovery_locks SET "ownerToken" = 'x' WHERE "lockKey" = ${lockKey}`;
            } else {
              await tx.$executeRaw`DELETE FROM public.discovery_locks WHERE "lockKey" = ${lockKey}`;
            }
          })
        ).rejects.toThrow(/permission denied|42501/i);
      }
    });

    it("8. appends abandonment diagnostic safely for SQL NULL, JSON literal null, object, and array errors", async () => {
      const cases = [
        { name: "sql_null", sql: "NULL", expectedLen: 1 },
        { name: "json_null", sql: "'null'::jsonb", expectedLen: 1 },
        { name: "json_object", sql: `'{"k":"v"}'::jsonb`, expectedLen: 1 },
        {
          name: "json_array",
          sql: `'[{"source":"PRIOR","message":"ok"}]'::jsonb`,
          expectedLen: 2,
        },
      ];

      for (const tc of cases) {
        const lockKey = makeLockKey();
        const config = makeConfig(lockKey);
        const staleRun = await directClient.discoveryRun.create({
          data: { triggeredBy: "CRON", status: "RUNNING", sourcesQueried: 8 },
        });
        createdRunIds.add(staleRun.id);

        await directClient.$executeRawUnsafe(
          `UPDATE public.discovery_runs SET "errors" = ${tc.sql} WHERE "id" = $1::uuid`,
          staleRun.id
        );
        await directClient.$executeRaw`
          INSERT INTO public.discovery_locks ("lockKey", "ownerToken", "runId", "acquiredAt", "heartbeatAt", "leaseExpiresAt", "updatedAt")
          VALUES (${lockKey}, 'stale-jsonb', ${staleRun.id}::uuid, clock_timestamp() - interval '5 minutes', clock_timestamp() - interval '5 minutes', clock_timestamp() - interval '1 minute', clock_timestamp())
        `;

        const winner = await lockMod.acquireDiscoveryLock({
          triggeredBy: "CRON",
          sourcesQueried: 8,
          config,
        });
        createdRunIds.add(winner.runId);

        const updated = await directClient.discoveryRun.findUnique({
          where: { id: staleRun.id },
          select: { status: true, errors: true },
        });
        expect(updated?.status, tc.name).toBe("FAILED");
        expect(Array.isArray(updated?.errors), tc.name).toBe(true);
        const arr = updated?.errors as Array<{ source: string; message: string }>;
        expect(arr, tc.name).toHaveLength(tc.expectedLen);
        expect(arr[arr.length - 1]).toEqual({
          source: "ENGINE",
          message: "Discovery run abandoned after lock lease expiration",
        });

        await lockMod.finalizeAndReleaseDiscoveryLock(winner, { status: "COMPLETED" });
      }
    });

    it("9. verifies role reset isolation across sequential transactions on pooled connection", async () => {
      const userId = randomUUID();
      createdUserIds.add(userId);

      await prismaMod.withUserDb(userId, async (tx) => {
        const rows = await tx.$queryRaw<Array<{ usr: string; sub: string }>>`
          SELECT current_user AS usr, current_setting('request.jwt.claim.sub', true) AS sub
        `;
        expect(rows[0]?.usr).toBe("authenticated");
        expect(rows[0]?.sub).toBe(userId);
      });

      const afterRows = await prismaMod.prisma.$queryRaw<
        Array<{ usr: string; sub: string | null }>
      >`
        SELECT current_user AS usr, NULLIF(current_setting('request.jwt.claim.sub', true), '') AS sub
      `;
      expect(afterRows[0]?.usr).toBe(EXPECTED_USER);
      expect(afterRows[0]?.sub).toBeNull();
    });
  }
);
