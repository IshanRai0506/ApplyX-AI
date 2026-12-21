import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const WORLDWIDE_DISCOVERY_LOCK_KEY = "worldwide_discovery";
export const DEFAULT_LEASE_DURATION_MS = 180_000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 60_000;
export const DEFAULT_LEASE_SAFETY_MARGIN_MS = 10_000;

export const LOCK_TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const;
export const FENCED_WRITE_TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const;
export const FENCED_USER_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

export class DiscoveryAlreadyRunningError extends Error {
  constructor(
    message = "A discovery run is already in progress. Please wait a few minutes."
  ) {
    super(message);
    this.name = "DiscoveryAlreadyRunningError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class DiscoveryLeaseLostError extends Error {
  constructor(message = "Discovery lock lease is no longer held by this run.") {
    super(message);
    this.name = "DiscoveryLeaseLostError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface DiscoveryLockConfigInput {
  lockKey?: string;
  leaseDurationMs?: number;
  heartbeatIntervalMs?: number;
  leaseSafetyMarginMs?: number;
}

export interface ResolvedDiscoveryLockConfig {
  lockKey: string;
  leaseDurationMs: number;
  heartbeatIntervalMs: number;
  leaseSafetyMarginMs: number;
}

export interface DiscoveryLeaseHandle {
  lockKey: string;
  ownerToken: string;
  runId: string;
  config: ResolvedDiscoveryLockConfig;
  pgDbNowMs: number;
  pgLeaseExpiresAtMs: number;
  safeLocalDeadlineMono: number;
}

export interface DiscoveryRunFinalizationData {
  status: string;
  jobsFound?: number;
  newJobs?: number;
  expiredRemoved?: number;
  matchesCreated?: number;
  sourceStatuses?: object;
  errors?: object;
}

type DbClockRow = {
  db_now: string;
  db_now_ms: number;
};

type LockRow = {
  ownerToken: string | null;
  runId: string | null;
  lease_expires_at_ms: number | null;
};

type LeaseExpiryRow = {
  lease_expires_at_ms: number;
};

export function resolveDiscoveryLockConfig(
  input?: DiscoveryLockConfigInput
): ResolvedDiscoveryLockConfig {
  const lockKey = input?.lockKey?.trim() || WORLDWIDE_DISCOVERY_LOCK_KEY;
  const leaseDurationMs = input?.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS;
  const heartbeatIntervalMs =
    input?.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  const leaseSafetyMarginMs =
    input?.leaseSafetyMarginMs ?? DEFAULT_LEASE_SAFETY_MARGIN_MS;

  if (!Number.isFinite(leaseDurationMs) || leaseDurationMs <= 0) {
    throw new RangeError(
      "leaseDurationMs must be a finite positive duration in milliseconds"
    );
  }
  if (!Number.isFinite(heartbeatIntervalMs) || heartbeatIntervalMs <= 0) {
    throw new RangeError(
      "heartbeatIntervalMs must be a finite positive duration in milliseconds"
    );
  }
  if (!Number.isFinite(leaseSafetyMarginMs) || leaseSafetyMarginMs < 0) {
    throw new RangeError(
      "leaseSafetyMarginMs must be a finite non-negative duration in milliseconds"
    );
  }
  if (heartbeatIntervalMs >= leaseDurationMs) {
    throw new RangeError("heartbeatIntervalMs must be less than leaseDurationMs");
  }
  if (leaseSafetyMarginMs >= leaseDurationMs / 3) {
    throw new RangeError(
      "leaseSafetyMarginMs must be less than one third of leaseDurationMs"
    );
  }

  return {
    lockKey,
    leaseDurationMs,
    heartbeatIntervalMs,
    leaseSafetyMarginMs,
  };
}

/**
 * Conservative local monotonic deadline anchored BEFORE sending the DB request.
 * Immune to client-server wall-clock skew and NTP adjustments. PostgreSQL
 * clock_timestamp() remains the authoritative ownership check.
 */
export function computeSafeLocalDeadlineMono(
  requestStartedMono: number,
  pgDbNowMs: number,
  pgLeaseExpiresAtMs: number,
  leaseSafetyMarginMs: number
): number {
  const grantedDurationMs = Math.max(0, pgLeaseExpiresAtMs - pgDbNowMs);
  return (
    requestStartedMono + Math.max(0, grantedDurationMs - leaseSafetyMarginMs)
  );
}

/**
 * Reads a single authoritative PostgreSQL timestamptz wall-clock value AFTER
 * the caller has already acquired the lock row. Never uses NOW() or
 * transaction_timestamp(), and never strips timezone info for TIMESTAMPTZ columns.
 */
export async function readPostLockDbClock(
  tx: Prisma.TransactionClient
): Promise<{ dbNow: string; dbNowMs: number }> {
  const rows = await tx.$queryRaw<DbClockRow[]>`
    WITH t AS (SELECT clock_timestamp() AS db_now)
    SELECT db_now::text AS db_now,
           (EXTRACT(EPOCH FROM db_now) * 1000)::double precision AS db_now_ms
    FROM t
  `;
  const row = rows[0];
  if (
    !row ||
    typeof row.db_now !== "string" ||
    !row.db_now ||
    typeof row.db_now_ms !== "number" ||
    !Number.isFinite(row.db_now_ms)
  ) {
    throw new DiscoveryLeaseLostError("Could not read authoritative database clock.");
  }
  return { dbNow: row.db_now, dbNowMs: row.db_now_ms };
}

/**
 * Acquires the singleton lock row in the requested mode, reads clock_timestamp()
 * in a separate statement after obtaining the row lock, and verifies ownerToken,
 * runId, and unexpired lease validity.
 */
export async function assertLockOwnership(
  tx: Prisma.TransactionClient,
  params: {
    lockKey: string;
    ownerToken: string;
    runId: string;
    mode: "FOR UPDATE" | "FOR SHARE";
  }
): Promise<{ dbNow: string; dbNowMs: number; leaseExpiresAtMs: number }> {
  const rows =
    params.mode === "FOR UPDATE"
      ? await tx.$queryRaw<LockRow[]>`
          SELECT "ownerToken",
                 "runId",
                 (EXTRACT(EPOCH FROM "leaseExpiresAt") * 1000)::double precision AS lease_expires_at_ms
          FROM public.discovery_locks
          WHERE "lockKey" = ${params.lockKey}
          FOR UPDATE
        `
      : await tx.$queryRaw<LockRow[]>`
          SELECT "ownerToken",
                 "runId",
                 (EXTRACT(EPOCH FROM "leaseExpiresAt") * 1000)::double precision AS lease_expires_at_ms
          FROM public.discovery_locks
          WHERE "lockKey" = ${params.lockKey}
          FOR SHARE
        `;

  const clock = await readPostLockDbClock(tx);
  const row = rows[0];

  if (
    !row ||
    row.ownerToken !== params.ownerToken ||
    row.runId !== params.runId ||
    row.lease_expires_at_ms === null ||
    !Number.isFinite(row.lease_expires_at_ms) ||
    row.lease_expires_at_ms <= clock.dbNowMs
  ) {
    throw new DiscoveryLeaseLostError();
  }

  return {
    dbNow: clock.dbNow,
    dbNowMs: clock.dbNowMs,
    leaseExpiresAtMs: row.lease_expires_at_ms,
  };
}

/**
 * Atomically acquires the singleton worldwide discovery lock inside a short
 * transaction using FOR UPDATE + post-lock clock_timestamp(). Rejects active
 * unexpired owners with DiscoveryAlreadyRunningError without creating a
 * DiscoveryRun record. Recovers expired leases and marks the displaced stale
 * RUNNING run FAILED in the same transaction.
 */
export async function acquireDiscoveryLock(params: {
  triggeredBy: "CRON" | "MANUAL";
  sourcesQueried: number;
  config: ResolvedDiscoveryLockConfig;
  monotonicNow?: () => number;
}): Promise<DiscoveryLeaseHandle> {
  const monotonicNow = params.monotonicNow ?? (() => performance.now());
  const requestStartedMono = monotonicNow();
  const { config } = params;
  const ownerToken = randomUUID();

  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO public.discovery_locks ("lockKey", "updatedAt")
      VALUES (${config.lockKey}, clock_timestamp())
      ON CONFLICT ("lockKey") DO NOTHING
    `;

    const lockRows = await tx.$queryRaw<LockRow[]>`
      SELECT "ownerToken",
             "runId",
             (EXTRACT(EPOCH FROM "leaseExpiresAt") * 1000)::double precision AS lease_expires_at_ms
      FROM public.discovery_locks
      WHERE "lockKey" = ${config.lockKey}
      FOR UPDATE
    `;

    const clock = await readPostLockDbClock(tx);
    const existing = lockRows[0];

    if (
      existing &&
      existing.lease_expires_at_ms !== null &&
      Number.isFinite(existing.lease_expires_at_ms) &&
      existing.lease_expires_at_ms > clock.dbNowMs
    ) {
      return { acquired: false as const };
    }

    const previousRunId = existing?.runId ?? null;
    const run = await tx.discoveryRun.create({
      data: {
        triggeredBy: params.triggeredBy,
        status: "RUNNING",
        sourcesQueried: params.sourcesQueried,
        startedAt: new Date(clock.dbNowMs),
      },
    });

    const updatedLockRows = await tx.$queryRaw<LeaseExpiryRow[]>`
      UPDATE public.discovery_locks
      SET "ownerToken" = ${ownerToken},
          "runId" = ${run.id}::uuid,
          "acquiredAt" = ${clock.dbNow}::timestamptz,
          "heartbeatAt" = ${clock.dbNow}::timestamptz,
          "leaseExpiresAt" = ${clock.dbNow}::timestamptz + (${config.leaseDurationMs}::double precision * interval '1 millisecond'),
          "updatedAt" = ${clock.dbNow}::timestamptz
      WHERE "lockKey" = ${config.lockKey}
      RETURNING (EXTRACT(EPOCH FROM "leaseExpiresAt") * 1000)::double precision AS lease_expires_at_ms
    `;

    const leaseExpiresAtMs = updatedLockRows[0]?.lease_expires_at_ms;
    if (typeof leaseExpiresAtMs !== "number" || !Number.isFinite(leaseExpiresAtMs)) {
      throw new DiscoveryLeaseLostError("Failed to persist discovery lock lease.");
    }

    if (previousRunId && previousRunId !== run.id) {
      await tx.$executeRaw`
        UPDATE public.discovery_runs
        SET "status" = 'FAILED',
            "finishedAt" = (${clock.dbNow}::timestamptz AT TIME ZONE 'UTC'),
            "errors" = (
              CASE
                WHEN jsonb_typeof("errors") = 'array' THEN "errors"
                ELSE '[]'::jsonb
              END
            ) || jsonb_build_array(
              jsonb_build_object(
                'source', 'ENGINE',
                'message', 'Discovery run abandoned after lock lease expiration'
              )
            )
        WHERE "id" = ${previousRunId}::uuid
          AND "status" = 'RUNNING'
      `;
    }

    return {
      acquired: true as const,
      runId: run.id,
      pgDbNowMs: clock.dbNowMs,
      pgLeaseExpiresAtMs: leaseExpiresAtMs,
    };
  }, LOCK_TX_OPTIONS);

  if (!result.acquired) {
    throw new DiscoveryAlreadyRunningError();
  }

  return {
    lockKey: config.lockKey,
    ownerToken,
    runId: result.runId,
    config,
    pgDbNowMs: result.pgDbNowMs,
    pgLeaseExpiresAtMs: result.pgLeaseExpiresAtMs,
    safeLocalDeadlineMono: computeSafeLocalDeadlineMono(
      requestStartedMono,
      result.pgDbNowMs,
      result.pgLeaseExpiresAtMs,
      config.leaseSafetyMarginMs
    ),
  };
}

/**
 * Verifies ownership and unexpired lease under FOR UPDATE + post-lock
 * clock_timestamp(), then extends the lease in the same transaction.
 */
export async function renewDiscoveryLock(
  lease: DiscoveryLeaseHandle,
  monotonicNow: () => number = () => performance.now()
): Promise<{
  pgDbNowMs: number;
  pgLeaseExpiresAtMs: number;
  safeLocalDeadlineMono: number;
}> {
  const requestStartedMono = monotonicNow();
  const renewed = await prisma.$transaction(async (tx) => {
    const clock = await assertLockOwnership(tx, {
      lockKey: lease.lockKey,
      ownerToken: lease.ownerToken,
      runId: lease.runId,
      mode: "FOR UPDATE",
    });

    const rows = await tx.$queryRaw<LeaseExpiryRow[]>`
      UPDATE public.discovery_locks
      SET "heartbeatAt" = ${clock.dbNow}::timestamptz,
          "leaseExpiresAt" = ${clock.dbNow}::timestamptz + (${lease.config.leaseDurationMs}::double precision * interval '1 millisecond'),
          "updatedAt" = ${clock.dbNow}::timestamptz
      WHERE "lockKey" = ${lease.lockKey}
        AND "ownerToken" = ${lease.ownerToken}
        AND "runId" = ${lease.runId}::uuid
      RETURNING (EXTRACT(EPOCH FROM "leaseExpiresAt") * 1000)::double precision AS lease_expires_at_ms
    `;

    const leaseExpiresAtMs = rows[0]?.lease_expires_at_ms;
    if (typeof leaseExpiresAtMs !== "number" || !Number.isFinite(leaseExpiresAtMs)) {
      throw new DiscoveryLeaseLostError();
    }

    return {
      pgDbNowMs: clock.dbNowMs,
      pgLeaseExpiresAtMs: leaseExpiresAtMs,
    };
  }, LOCK_TX_OPTIONS);

  const safeLocalDeadlineMono = computeSafeLocalDeadlineMono(
    requestStartedMono,
    renewed.pgDbNowMs,
    renewed.pgLeaseExpiresAtMs,
    lease.config.leaseSafetyMarginMs
  );

  lease.pgDbNowMs = renewed.pgDbNowMs;
  lease.pgLeaseExpiresAtMs = renewed.pgLeaseExpiresAtMs;
  lease.safeLocalDeadlineMono = safeLocalDeadlineMono;

  return {
    pgDbNowMs: renewed.pgDbNowMs,
    pgLeaseExpiresAtMs: renewed.pgLeaseExpiresAtMs,
    safeLocalDeadlineMono,
  };
}

/**
 * Executes a server-role persistence write inside a top-level transaction
 * strictly fenced by a FOR SHARE row lock and post-lock clock_timestamp().
 */
export async function runFencedDbWrite<T>(
  lease: DiscoveryLeaseHandle,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await assertLockOwnership(tx, {
      lockKey: lease.lockKey,
      ownerToken: lease.ownerToken,
      runId: lease.runId,
      mode: "FOR SHARE",
    });
    return fn(tx);
  }, FENCED_WRITE_TX_OPTIONS);
}

/**
 * Atomically verifies ownership and unexpired lease under FOR UPDATE + post-lock
 * clock_timestamp(), finalizes the associated RUNNING DiscoveryRun, and releases
 * the singleton lock row in the same transaction. Never allows an old owner to
 * finalize after lease expiry or takeover.
 */
export async function finalizeAndReleaseDiscoveryLock(
  lease: DiscoveryLeaseHandle,
  data: DiscoveryRunFinalizationData
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const clock = await assertLockOwnership(tx, {
      lockKey: lease.lockKey,
      ownerToken: lease.ownerToken,
      runId: lease.runId,
      mode: "FOR UPDATE",
    });

    const updated = await tx.discoveryRun.updateMany({
      where: {
        id: lease.runId,
        status: "RUNNING",
      },
      data: {
        ...data,
        finishedAt: new Date(clock.dbNowMs),
      },
    });

    if (updated.count !== 1) {
      throw new DiscoveryLeaseLostError(
        "Discovery run is no longer in RUNNING state."
      );
    }

    const released = await tx.$executeRaw`
      UPDATE public.discovery_locks
      SET "ownerToken" = NULL,
          "runId" = NULL,
          "acquiredAt" = NULL,
          "heartbeatAt" = NULL,
          "leaseExpiresAt" = NULL,
          "updatedAt" = ${clock.dbNow}::timestamptz
      WHERE "lockKey" = ${lease.lockKey}
        AND "ownerToken" = ${lease.ownerToken}
        AND "runId" = ${lease.runId}::uuid
    `;

    if (released !== 1) {
      throw new DiscoveryLeaseLostError("Failed to release discovery lock.");
    }
  }, LOCK_TX_OPTIONS);
}
