/**
 * Shared in-memory mock helper for tests that exercise `runWorldwideDiscovery`
 * and `src/services/discovery/lock.ts` without connecting to PostgreSQL.
 *
 * IMPORTANT: This helper simulates lock-row state transitions for unit testing
 * only. It CANNOT prove real PostgreSQL MVCC, FOR UPDATE / FOR SHARE blocking,
 * or PgBouncer transaction-pooling guarantees.
 */

export interface MockDiscoveryLockRow {
  lockKey: string;
  ownerToken: string | null;
  runId: string | null;
  acquiredAt: Date | null;
  heartbeatAt: Date | null;
  leaseExpiresAt: Date | null;
  updatedAt: Date;
}

export interface MockLockStore {
  locks: Map<string, MockDiscoveryLockRow>;
  nowMs: () => number;
  reset: () => void;
  setExpiredLock: (lockKey: string, runId: string, ownerToken?: string, ageMs?: number) => void;
  setActiveLock: (lockKey: string, runId: string, ownerToken?: string, ttlMs?: number) => void;
}

export function createMockLockStore(nowMs: () => number = Date.now): MockLockStore {
  const locks = new Map<string, MockDiscoveryLockRow>();
  return {
    locks,
    nowMs,
    reset() {
      locks.clear();
    },
    setExpiredLock(lockKey, runId, ownerToken = "stale-owner", ageMs = 60_000) {
      const now = nowMs();
      locks.set(lockKey, {
        lockKey,
        ownerToken,
        runId,
        acquiredAt: new Date(now - ageMs - 180_000),
        heartbeatAt: new Date(now - ageMs - 60_000),
        leaseExpiresAt: new Date(now - ageMs),
        updatedAt: new Date(now - ageMs),
      });
    },
    setActiveLock(lockKey, runId, ownerToken = "active-owner", ttlMs = 180_000) {
      const now = nowMs();
      locks.set(lockKey, {
        lockKey,
        ownerToken,
        runId,
        acquiredAt: new Date(now),
        heartbeatAt: new Date(now),
        leaseExpiresAt: new Date(now + ttlMs),
        updatedAt: new Date(now),
      });
    },
  };
}

function sqlTextFromTagged(strings: TemplateStringsArray): string {
  return strings.join("?").replace(/\s+/g, " ").trim();
}

export function createMockLockSqlHandlers(
  store: MockLockStore,
  onAbandonedRun?: (runId: string, finishedAt: Date) => void
) {
  const $queryRaw = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = sqlTextFromTagged(strings);

    // readPostLockDbClock
    if (sql.includes("clock_timestamp() AS db_now")) {
      const nowMs = store.nowMs();
      return [{ db_now: new Date(nowMs).toISOString(), db_now_ms: nowMs }];
    }

    // SELECT ... FROM public.discovery_locks WHERE "lockKey" = ? FOR UPDATE / FOR SHARE
    if (sql.includes('FROM public.discovery_locks') && sql.includes('WHERE "lockKey" =')) {
      const lockKey = String(values[0]);
      const row = store.locks.get(lockKey);
      if (!row) return [];
      return [
        {
          ownerToken: row.ownerToken,
          runId: row.runId,
          lease_expires_at_ms: row.leaseExpiresAt ? row.leaseExpiresAt.getTime() : null,
        },
      ];
    }

    // UPDATE public.discovery_locks ... acquire or renew ... RETURNING lease_expires_at_ms
    if (sql.includes("UPDATE public.discovery_locks") && sql.includes('SET "ownerToken" =')) {
      const [ownerToken, runId, acquiredAt, heartbeatAt, , leaseMs, updatedAt, lockKey] = values;
      const key = String(lockKey);
      const baseMs = Date.parse(String(acquiredAt));
      const expiresMs = baseMs + Number(leaseMs);
      store.locks.set(key, {
        lockKey: key,
        ownerToken: String(ownerToken),
        runId: String(runId),
        acquiredAt: new Date(baseMs),
        heartbeatAt: new Date(Date.parse(String(heartbeatAt))),
        leaseExpiresAt: new Date(expiresMs),
        updatedAt: new Date(Date.parse(String(updatedAt))),
      });
      return [{ lease_expires_at_ms: expiresMs }];
    }

    if (sql.includes("UPDATE public.discovery_locks") && sql.includes('SET "heartbeatAt" =')) {
      const [heartbeatAt, , leaseMs, updatedAt, lockKey, ownerToken, runId] = values;
      const key = String(lockKey);
      const existing = store.locks.get(key);
      if (!existing || existing.ownerToken !== String(ownerToken) || existing.runId !== String(runId)) {
        return [];
      }
      const baseMs = Date.parse(String(heartbeatAt));
      const expiresMs = baseMs + Number(leaseMs);
      existing.heartbeatAt = new Date(baseMs);
      existing.leaseExpiresAt = new Date(expiresMs);
      existing.updatedAt = new Date(Date.parse(String(updatedAt)));
      return [{ lease_expires_at_ms: expiresMs }];
    }

    return [];
  };

  const $executeRaw = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = sqlTextFromTagged(strings);

    // INSERT INTO public.discovery_locks ... ON CONFLICT DO NOTHING
    if (sql.includes("INSERT INTO public.discovery_locks")) {
      const lockKey = String(values[0]);
      if (!store.locks.has(lockKey)) {
        const now = new Date(store.nowMs());
        store.locks.set(lockKey, {
          lockKey,
          ownerToken: null,
          runId: null,
          acquiredAt: null,
          heartbeatAt: null,
          leaseExpiresAt: null,
          updatedAt: now,
        });
        return 1;
      }
      return 0;
    }

    // Release lock: SET "ownerToken" = NULL ...
    if (sql.includes("UPDATE public.discovery_locks") && sql.includes('"ownerToken" = NULL')) {
      const [updatedAt, lockKey, ownerToken, runId] = values;
      const key = String(lockKey);
      const existing = store.locks.get(key);
      if (!existing || existing.ownerToken !== String(ownerToken) || existing.runId !== String(runId)) {
        return 0;
      }
      existing.ownerToken = null;
      existing.runId = null;
      existing.acquiredAt = null;
      existing.heartbeatAt = null;
      existing.leaseExpiresAt = null;
      existing.updatedAt = new Date(Date.parse(String(updatedAt)));
      return 1;
    }

    // Mark displaced stale RUNNING run FAILED
    if (sql.includes("UPDATE public.discovery_runs") && sql.includes("abandoned after lock lease expiration")) {
      const [finishedAt, runId] = values;
      onAbandonedRun?.(String(runId), new Date(Date.parse(String(finishedAt))));
      return 1;
    }

    return 0;
  };

  return { $queryRaw, $executeRaw };
}

/**
 * Attaches an in-memory lock transaction simulator to a Prisma-like mock object
 * via `vi.spyOn` (used by tests that import real `@/lib/prisma` instead of `vi.mock`).
 */
export function buildMockTxFromPrisma(
  prismaObj: { discoveryRun: unknown; job: unknown },
  store: MockLockStore,
  onAbandonedRun?: (runId: string, finishedAt: Date) => void
) {
  const { $queryRaw, $executeRaw } = createMockLockSqlHandlers(store, onAbandonedRun);
  return {
    $queryRaw,
    $executeRaw,
    discoveryRun: prismaObj.discoveryRun,
    job: prismaObj.job,
  };
}
