import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import {
  applicationNoteSchema,
  createReminderSchema,
  updateReminderSchema,
} from "@/lib/validations/application";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const APP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOTE_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REMINDER_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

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

import { POST as createNote } from "@/app/api/applications/[id]/notes/route";
import {
  PATCH as updateNote,
  DELETE as deleteNote,
} from "@/app/api/applications/[id]/notes/[noteId]/route";
import {
  POST as createReminder,
  PATCH as updateReminder,
  DELETE as deleteReminder,
} from "@/app/api/reminders/route";
import { PATCH as patchApplication } from "@/app/api/applications/[id]/route";

describe("Tracker notes & reminders schemas", () => {
  it("validates applicationNoteSchema boundaries", () => {
    expect(applicationNoteSchema.safeParse({ content: "  Spoke with hiring manager  " }).success).toBe(true);
    expect(applicationNoteSchema.safeParse({ content: "   " }).success).toBe(false);
    expect(applicationNoteSchema.safeParse({ content: "a".repeat(4001) }).success).toBe(false);
  });

  it("validates createReminderSchema and updateReminderSchema", () => {
    expect(
      createReminderSchema.safeParse({
        applicationId: APP_A,
        title: "Follow up",
        dueAt: "2026-12-20T10:00:00.000Z",
      }).success
    ).toBe(true);
    expect(
      createReminderSchema.safeParse({
        applicationId: "bad-id",
        title: "Follow up",
        dueAt: "2026-12-20T10:00:00.000Z",
      }).success
    ).toBe(false);
    expect(
      updateReminderSchema.safeParse({ id: REMINDER_A, completed: true }).success
    ).toBe(true);
    expect(
      updateReminderSchema.safeParse({ id: "not-a-uuid", completed: true }).success
    ).toBe(false);
  });
});

describe("ApplicationNote CRUD API & ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests", async () => {
    mockRequireApiUser.mockResolvedValue({
      user: null,
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const req = new NextRequest("http://localhost/api/applications/x/notes", {
      method: "POST",
      body: JSON.stringify({ content: "Hello" }),
    });
    const res = await createNote(req, { params: Promise.resolve({ id: APP_A }) });
    expect(res.status).toBe(401);
  });

  it("rejects invalid application and note UUIDs", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const badAppRes = await createNote(
      new NextRequest("http://localhost/api/applications/bad/notes", {
        method: "POST",
        body: JSON.stringify({ content: "Test note" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(badAppRes.status).toBe(400);

    const badNoteRes = await updateNote(
      new NextRequest("http://localhost/api/applications/x/notes/bad", {
        method: "PATCH",
        body: JSON.stringify({ content: "Updated" }),
      }),
      { params: Promise.resolve({ id: APP_A, noteId: "not-a-uuid" }) }
    );
    expect(badNoteRes.status).toBe(400);
  });

  it("creates, updates, and deletes a note for the owning user", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const createdNote = {
      id: NOTE_A,
      userId: USER_A,
      applicationId: APP_A,
      content: "Initial note",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        application: {
          findFirst: vi.fn().mockResolvedValue({ id: APP_A }),
        },
        applicationNote: {
          create: vi.fn().mockResolvedValue(createdNote),
          findFirst: vi.fn().mockResolvedValue({ id: NOTE_A }),
          update: vi.fn().mockResolvedValue({ ...createdNote, content: "Edited note" }),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      })
    );

    const postRes = await createNote(
      new NextRequest(`http://localhost/api/applications/${APP_A}/notes`, {
        method: "POST",
        body: JSON.stringify({ content: "Initial note" }),
      }),
      { params: Promise.resolve({ id: APP_A }) }
    );
    expect(postRes.status).toBe(201);
    const postJson = await postRes.json();
    expect(postJson.note.content).toBe("Initial note");

    const patchRes = await updateNote(
      new NextRequest(`http://localhost/api/applications/${APP_A}/notes/${NOTE_A}`, {
        method: "PATCH",
        body: JSON.stringify({ content: "Edited note" }),
      }),
      { params: Promise.resolve({ id: APP_A, noteId: NOTE_A }) }
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.note.content).toBe("Edited note");

    const delRes = await deleteNote(
      new NextRequest(`http://localhost/api/applications/${APP_A}/notes/${NOTE_A}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: APP_A, noteId: NOTE_A }) }
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true });
  });

  it("blocks cross-user note creation, update, and deletion", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_B }, errorResponse: null });

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        application: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
        applicationNote: {
          findFirst: vi.fn().mockResolvedValue(null),
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
      })
    );

    const postRes = await createNote(
      new NextRequest(`http://localhost/api/applications/${APP_A}/notes`, {
        method: "POST",
        body: JSON.stringify({ content: "Cross-user attempt" }),
      }),
      { params: Promise.resolve({ id: APP_A }) }
    );
    expect(postRes.status).toBe(404);

    const patchRes = await updateNote(
      new NextRequest(`http://localhost/api/applications/${APP_A}/notes/${NOTE_A}`, {
        method: "PATCH",
        body: JSON.stringify({ content: "Tamper" }),
      }),
      { params: Promise.resolve({ id: APP_A, noteId: NOTE_A }) }
    );
    expect(patchRes.status).toBe(404);

    const delRes = await deleteNote(
      new NextRequest(`http://localhost/api/applications/${APP_A}/notes/${NOTE_A}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: APP_A, noteId: NOTE_A }) }
    );
    expect(delRes.status).toBe(404);
  });
});

describe("Reminders API & ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates, completes, and deletes a reminder for the owner", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const created = {
      id: REMINDER_A,
      userId: USER_A,
      applicationId: APP_A,
      title: "Send follow-up",
      description: null,
      dueAt: new Date("2026-12-20T10:00:00.000Z").toISOString(),
      completed: false,
    };

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        application: { findFirst: vi.fn().mockResolvedValue({ id: APP_A }) },
        reminder: {
          create: vi.fn().mockResolvedValue(created),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      })
    );

    const postRes = await createReminder(
      new NextRequest("http://localhost/api/reminders", {
        method: "POST",
        body: JSON.stringify({
          applicationId: APP_A,
          title: "Send follow-up",
          dueAt: "2026-12-20T10:00:00.000Z",
        }),
      })
    );
    expect(postRes.status).toBe(201);

    const patchRes = await updateReminder(
      new NextRequest("http://localhost/api/reminders", {
        method: "PATCH",
        body: JSON.stringify({ id: REMINDER_A, completed: true }),
      })
    );
    expect(patchRes.status).toBe(200);

    const delRes = await deleteReminder(
      new NextRequest(`http://localhost/api/reminders?id=${REMINDER_A}`, {
        method: "DELETE",
      })
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true });
  });

  it("blocks cross-user reminder creation, completion, and deletion", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_B }, errorResponse: null });

    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        application: { findFirst: vi.fn().mockResolvedValue(null) },
        reminder: {
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
      })
    );

    const postRes = await createReminder(
      new NextRequest("http://localhost/api/reminders", {
        method: "POST",
        body: JSON.stringify({
          applicationId: APP_A,
          title: "Hijack",
          dueAt: "2026-12-20T10:00:00.000Z",
        }),
      })
    );
    expect(postRes.status).toBe(404);

    const patchRes = await updateReminder(
      new NextRequest("http://localhost/api/reminders", {
        method: "PATCH",
        body: JSON.stringify({ id: REMINDER_A, completed: true }),
      })
    );
    expect(patchRes.status).toBe(404);

    const delRes = await deleteReminder(
      new NextRequest(`http://localhost/api/reminders?id=${REMINDER_A}`, {
        method: "DELETE",
      })
    );
    expect(delRes.status).toBe(404);
  });

  it("records genuine timeline event only when status changes and preserves submission confirmation", async () => {
    mockRequireApiUser.mockResolvedValue({ user: { id: USER_A }, errorResponse: null });

    const eventCreate = vi.fn().mockResolvedValue({});
    mockWithUserDb.mockImplementation(async (_uid, fn) =>
      fn({
        application: {
          findFirst: vi.fn().mockResolvedValue({
            id: APP_A,
            userId: USER_A,
            status: "SAVED",
            userConfirmed: false,
            submittedAt: null,
          }),
          update: vi.fn().mockResolvedValue({ id: APP_A, status: "PREPARING" }),
        },
        applicationEvent: { create: eventCreate },
        applicationNote: { create: vi.fn() },
      })
    );

    // Blocked SUBMITTED without explicit confirmation
    const blockedRes = await patchApplication(
      new NextRequest(`http://localhost/api/applications/${APP_A}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "SUBMITTED" }),
      }),
      { params: Promise.resolve({ id: APP_A }) }
    );
    expect(blockedRes.status).toBe(400);
    expect(eventCreate).not.toHaveBeenCalled();

    // Valid transition SAVED -> PREPARING records genuine ApplicationEvent
    const validRes = await patchApplication(
      new NextRequest(`http://localhost/api/applications/${APP_A}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "PREPARING" }),
      }),
      { params: Promise.resolve({ id: APP_A }) }
    );
    expect(validRes.status).toBe(200);
    expect(eventCreate).toHaveBeenCalledTimes(1);
    expect(eventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStatus: "SAVED",
          toStatus: "PREPARING",
        }),
      })
    );
  });
});
