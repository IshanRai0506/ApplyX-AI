import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { markNotificationsReadSchema } from "@/lib/validations/notification";

const USER_A = "11111111-1111-4111-8111-111111111111";
const NOTIF_1 = "aaaa1111-1111-4111-8111-111111111111";
const NOTIF_2 = "aaaa2222-2222-4222-8222-222222222222";
const REM_OVERDUE = "bbbb1111-1111-4111-8111-111111111111";
const REM_UPCOMING = "bbbb2222-2222-4222-8222-222222222222";
const APP_1 = "cccc1111-1111-4111-8111-111111111111";

const { mockRequireApiUser, mockWithUserDb } = vi.hoisted(() => ({
  mockRequireApiUser: vi.fn(),
  mockWithUserDb: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: mockRequireApiUser,
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: mockWithUserDb,
}));

import { GET as getNotifications, PATCH as patchNotifications } from "@/app/api/notifications/route";

describe("Notifications validation schema", () => {
  it("accepts markAll or valid notificationId UUID and rejects invalid inputs", () => {
    expect(markNotificationsReadSchema.safeParse({ markAll: true }).success).toBe(true);
    expect(markNotificationsReadSchema.safeParse({ notificationId: NOTIF_1 }).success).toBe(true);
    expect(markNotificationsReadSchema.safeParse({ notificationId: "not-a-uuid" }).success).toBe(false);
    expect(markNotificationsReadSchema.safeParse({ markAll: false }).success).toBe(false);
    expect(markNotificationsReadSchema.safeParse({}).success).toBe(false);
  });
});

describe("GET /api/notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests", async () => {
    mockRequireApiUser.mockResolvedValue({
      user: null,
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await getNotifications();
    expect(res.status).toBe(401);
  });

  it("unifies notifications and incomplete reminders sorted by urgency with deep links and deduplication", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const now = Date.now();
    const reminderFindMany = vi.fn().mockResolvedValue([
      {
        id: REM_UPCOMING,
        title: "Upcoming interview prep",
        description: null,
        dueAt: new Date(now + 2 * 60 * 60 * 1000),
        completed: false,
        applicationId: APP_1,
        application: { id: APP_1, company: "Acme", jobTitle: "Backend Engineer" },
      },
      {
        id: REM_OVERDUE,
        title: "Overdue follow-up",
        description: "Ping recruiter",
        dueAt: new Date(now - 3 * 60 * 60 * 1000),
        completed: false,
        applicationId: APP_1,
        application: { id: APP_1, company: "Acme", jobTitle: "Backend Engineer" },
      },
      // Duplicate reminder row should be deduplicated
      {
        id: REM_OVERDUE,
        title: "Overdue follow-up",
        description: "Ping recruiter",
        dueAt: new Date(now - 3 * 60 * 60 * 1000),
        completed: false,
        applicationId: APP_1,
        application: { id: APP_1, company: "Acme", jobTitle: "Backend Engineer" },
      },
    ]);

    const notificationFindMany = vi.fn().mockResolvedValue([
      {
        id: NOTIF_2,
        title: "Read notice",
        message: "Older read item",
        read: true,
        jobId: null,
        createdAt: new Date(now - 60 * 60 * 1000),
      },
      {
        id: NOTIF_1,
        title: "New matched jobs",
        message: "3 jobs discovered",
        read: false,
        jobId: "dddd1111-1111-4111-8111-111111111111",
        createdAt: new Date(now - 10 * 60 * 1000),
      },
    ]);

    mockWithUserDb.mockImplementation(async (uid, fn) => {
      expect(uid).toBe(USER_A);
      return fn({
        notification: {
          findMany: notificationFindMany,
          count: vi.fn().mockResolvedValue(1),
        },
        reminder: {
          findMany: reminderFindMany,
        },
      });
    });

    const res = await getNotifications();
    expect(res.status).toBe(200);
    const json = await res.json();

    // Verify query filters exclude completed reminders and scope to userId
    expect(reminderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: USER_A,
          completed: false,
        }),
        take: 15,
      })
    );

    expect(json.unreadCount).toBe(1);
    expect(json.overdueReminderCount).toBe(1);
    expect(json.upcomingReminderCount).toBe(1);
    expect(json.items).toHaveLength(4);

    // Urgency order: OVERDUE -> UNREAD NOTIFICATION -> UPCOMING -> READ NOTIFICATION
    expect(json.items.map((i: { type: string }) => i.type)).toEqual([
      "REMINDER_OVERDUE",
      "NOTIFICATION",
      "REMINDER_UPCOMING",
      "NOTIFICATION",
    ]);
    expect(json.items[0].href).toBe(`/dashboard/tracker?applicationId=${APP_1}`);
    expect("read" in json.items[0]).toBe(false);
    expect(json.items[1].read).toBe(false);
    expect(json.items[3].read).toBe(true);
  });

  it("caps total unified items at 30", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });
    const now = Date.now();

    const manyNotifs = Array.from({ length: 20 }, (_, i) => ({
      id: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      title: `Notif ${i}`,
      message: "Msg",
      read: false,
      jobId: null,
      createdAt: new Date(now - i * 1000),
    }));
    const manyReminders = Array.from({ length: 15 }, (_, i) => ({
      id: `20000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      title: `Rem ${i}`,
      description: null,
      dueAt: new Date(now + (i + 1) * 60000),
      completed: false,
      applicationId: null,
      application: null,
    }));

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        notification: {
          findMany: vi.fn().mockResolvedValue(manyNotifs),
          count: vi.fn().mockResolvedValue(20),
        },
        reminder: {
          findMany: vi.fn().mockResolvedValue(manyReminders),
        },
      })
    );

    const res = await getNotifications();
    const json = await res.json();
    expect(json.items).toHaveLength(30);
  });
});

describe("PATCH /api/notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated and invalid payloads", async () => {
    mockRequireApiUser.mockResolvedValue({
      user: null,
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    const unauth = await patchNotifications(
      new NextRequest("http://localhost/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      })
    );
    expect(unauth.status).toBe(401);

    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });
    const bad = await patchNotifications(
      new NextRequest("http://localhost/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ notificationId: "bad" }),
      })
    );
    expect(bad.status).toBe(400);
  });

  it("marks one notification read and returns 404 for cross-user or missing IDs", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const updateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({ notification: { updateMany } })
    );

    const okRes = await patchNotifications(
      new NextRequest("http://localhost/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ notificationId: NOTIF_1 }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ updated: true, notificationId: NOTIF_1 });

    const notFoundRes = await patchNotifications(
      new NextRequest("http://localhost/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ notificationId: NOTIF_2 }),
      })
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("marks all unread notifications as read for the authenticated user", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({ notification: { updateMany } })
    );

    const res = await patchNotifications(
      new NextRequest("http://localhost/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ markedAll: true, updatedCount: 3 });
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: USER_A, read: false },
      data: { read: true },
    });
  });
});
