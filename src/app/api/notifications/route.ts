import { NextResponse, type NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { markNotificationsReadSchema } from "@/lib/validations/notification";

const MAX_NOTIFICATIONS = 20;
const MAX_REMINDERS = 15;
const MAX_FEED_ITEMS = 30;
const UPCOMING_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export type NotificationFeedItem =
  | {
      id: string;
      recordId: string;
      type: "NOTIFICATION";
      title: string;
      message: string;
      read: boolean;
      jobId: string | null;
      applicationId: null;
      href: string;
      timestamp: string;
    }
  | {
      id: string;
      recordId: string;
      type: "REMINDER_OVERDUE" | "REMINDER_UPCOMING";
      title: string;
      message: string;
      dueAt: string;
      applicationId: string | null;
      href: string;
      timestamp: string;
    };

function getUrgencyRank(item: NotificationFeedItem): number {
  if (item.type === "REMINDER_OVERDUE") return 0;
  if (item.type === "NOTIFICATION" && !item.read) return 1;
  if (item.type === "REMINDER_UPCOMING") return 2;
  return 3;
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const now = new Date();
  const upcomingCutoff = new Date(now.getTime() + UPCOMING_WINDOW_MS);

  const data = await withUserDb(auth.user.id, async (tx) => {
    const [notifications, unreadCount, reminders] = await Promise.all([
      tx.notification.findMany({
        where: { userId: auth.user.id },
        orderBy: { createdAt: "desc" },
        take: MAX_NOTIFICATIONS,
      }),
      tx.notification.count({
        where: { userId: auth.user.id, read: false },
      }),
      tx.reminder.findMany({
        where: {
          userId: auth.user.id,
          completed: false,
          dueAt: { lte: upcomingCutoff },
        },
        include: {
          application: {
            select: {
              id: true,
              company: true,
              jobTitle: true,
            },
          },
        },
        orderBy: { dueAt: "asc" },
        take: MAX_REMINDERS,
      }),
    ]);

    return { notifications, unreadCount, reminders };
  });

  const seenReminderIds = new Set<string>();
  const feed: NotificationFeedItem[] = [];
  let overdueReminderCount = 0;
  let upcomingReminderCount = 0;

  for (const reminder of data.reminders) {
    if (seenReminderIds.has(reminder.id)) continue;
    seenReminderIds.add(reminder.id);

    const isOverdue = reminder.dueAt.getTime() < now.getTime();
    if (isOverdue) {
      overdueReminderCount += 1;
    } else {
      upcomingReminderCount += 1;
    }

    const appSummary = reminder.application
      ? `${reminder.application.jobTitle} at ${reminder.application.company}`
      : reminder.description?.trim() || "Scheduled follow-up reminder";

    feed.push({
      id: `reminder:${reminder.id}`,
      recordId: reminder.id,
      type: isOverdue ? "REMINDER_OVERDUE" : "REMINDER_UPCOMING",
      title: reminder.title,
      message: appSummary,
      dueAt: reminder.dueAt.toISOString(),
      applicationId: reminder.applicationId,
      href: reminder.applicationId
        ? `/dashboard/tracker?applicationId=${encodeURIComponent(reminder.applicationId)}`
        : "/dashboard/tracker",
      timestamp: reminder.dueAt.toISOString(),
    });
  }

  for (const notif of data.notifications) {
    feed.push({
      id: `notification:${notif.id}`,
      recordId: notif.id,
      type: "NOTIFICATION",
      title: notif.title,
      message: notif.message,
      read: notif.read,
      jobId: notif.jobId,
      applicationId: null,
      href: notif.jobId ? "/dashboard/jobs" : "/dashboard/tracker",
      timestamp: notif.createdAt.toISOString(),
    });
  }

  feed.sort((a, b) => {
    const rankDiff = getUrgencyRank(a) - getUrgencyRank(b);
    if (rankDiff !== 0) return rankDiff;

    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();
    // Reminders sort soonest/oldest-overdue first; notifications sort newest first
    if (a.type !== "NOTIFICATION" && b.type !== "NOTIFICATION") {
      return timeA - timeB;
    }
    return timeB - timeA;
  });

  return NextResponse.json({
    items: feed.slice(0, MAX_FEED_ITEMS),
    unreadCount: data.unreadCount,
    overdueReminderCount,
    upcomingReminderCount,
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = markNotificationsReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide either { markAll: true } or a valid { notificationId }." },
      { status: 400 }
    );
  }

  if ("markAll" in parsed.data) {
    const result = await withUserDb(auth.user.id, (tx) =>
      tx.notification.updateMany({
        where: { userId: auth.user.id, read: false },
        data: { read: true },
      })
    );
    return NextResponse.json({
      markedAll: true,
      updatedCount: result.count,
    });
  }

  const notificationId = parsed.data.notificationId;
  const result = await withUserDb(auth.user.id, (tx) =>
    tx.notification.updateMany({
      where: { id: notificationId, userId: auth.user.id },
      data: { read: true },
    })
  );

  if (result.count === 0) {
    return NextResponse.json({ error: "Notification not found" }, { status: 404 });
  }

  return NextResponse.json({
    updated: true,
    notificationId,
  });
}
