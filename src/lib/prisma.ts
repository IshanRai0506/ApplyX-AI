import { PrismaClient, type Prisma } from "@prisma/client";
import { z } from "zod";

const uuidSchema = z.string().uuid();

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Executes database operations inside a transaction with PostgreSQL RLS user context.
 * Sets `request.jwt.claim.sub` locally for the transaction so RLS policies using
 * `current_app_user_id()` / `auth.uid()` enforce strict per-user isolation even over pooled connections.
 */
export async function withUserDb<T>(
  userId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  const validUserId = uuidSchema.parse(userId);
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT
          set_config('role', 'authenticated', true),
          set_config('request.jwt.claim.sub', ${validUserId}, true)
      `;
      return fn(tx);
    },
    { maxWait: 10_000, timeout: 20_000 }
  );
}

/**
 * Executes user-scoped RLS operations inside the same transaction AFTER running
 * a server-role precondition hook (e.g. acquiring a `FOR SHARE` discovery lock
 * row fence). PostgreSQL row locks remain held across `SET LOCAL ROLE authenticated`
 * until the transaction commits or rolls back.
 */
export async function withUserDbFenced<T>(
  userId: string,
  beforeRoleSwitch: (tx: Prisma.TransactionClient) => Promise<void>,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  txOptions?: { maxWait?: number; timeout?: number }
): Promise<T> {
  const validUserId = uuidSchema.parse(userId);
  return prisma.$transaction(
    async (tx) => {
      await beforeRoleSwitch(tx);
      await tx.$queryRaw`
        SELECT
          set_config('role', 'authenticated', true),
          set_config('request.jwt.claim.sub', ${validUserId}, true)
      `;
      return fn(tx);
    },
    {
      maxWait: txOptions?.maxWait ?? 10_000,
      timeout: txOptions?.timeout ?? 20_000,
    }
  );
}
