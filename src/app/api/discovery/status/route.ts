import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { prisma, withUserDb } from "@/lib/prisma";

function getNextDailyUtcRun(): string {
  const now = new Date();
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 6, 0, 0, 0)
  );
  if (next <= now) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.toISOString();
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const [recentRuns, notifications, publicJobsCount] = await Promise.all([
    prisma.discoveryRun.findMany({
      orderBy: { startedAt: "desc" },
      take: 5,
      select: {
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
      },
    }),
    withUserDb(auth.user.id, (tx) =>
      tx.notification.findMany({
        where: { userId: auth.user.id },
        orderBy: { createdAt: "desc" },
        take: 10,
      })
    ),
    prisma.job.count({ where: { isPublic: true, isExpired: false } }),
  ]);

  return NextResponse.json({
    latestRun: recentRuns[0] ?? null,
    recentRuns,
    nextScheduledRun: getNextDailyUtcRun(),
    publicJobsCount,
    notifications,
  });
}

export async function PATCH() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  await withUserDb(auth.user.id, (tx) =>
    tx.notification.updateMany({
      where: { userId: auth.user.id, read: false },
      data: { read: true },
    })
  );

  return NextResponse.json({ markedRead: true });
}
