import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createReminderSchema, updateReminderSchema } from "@/lib/validations/application";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const reminders = await withUserDb(auth.user.id, (tx) =>
    tx.reminder.findMany({
      where: { userId: auth.user.id },
      orderBy: [{ completed: "asc" }, { dueAt: "asc" }],
      take: 50,
    })
  );

  return NextResponse.json({ reminders });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = createReminderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid reminder payload" }, { status: 400 });
  }

  const result = await withUserDb(auth.user.id, async (tx) => {
    if (parsed.data.applicationId) {
      const app = await tx.application.findFirst({
        where: { id: parsed.data.applicationId, userId: auth.user.id },
        select: { id: true },
      });
      if (!app) {
        return { notFound: true as const };
      }
    }

    const reminder = await tx.reminder.create({
      data: {
        userId: auth.user.id,
        applicationId: parsed.data.applicationId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        dueAt: new Date(parsed.data.dueAt),
      },
    });
    return { reminder };
  });

  if ("notFound" in result) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  return NextResponse.json({ reminder: result.reminder }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = updateReminderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid reminder update" }, { status: 400 });
  }

  const updated = await withUserDb(auth.user.id, (tx) =>
    tx.reminder.updateMany({
      where: { id: parsed.data.id, userId: auth.user.id },
      data: { completed: parsed.data.completed },
    })
  );

  if (updated.count === 0) {
    return NextResponse.json({ error: "Reminder not found" }, { status: 404 });
  }

  return NextResponse.json({ updated: true });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const queryId = request.nextUrl.searchParams.get("id");
  const body = queryId ? null : await request.json().catch(() => null);
  const reminderId = queryId ?? (body && typeof body.id === "string" ? body.id : null);

  if (!reminderId || !z.string().uuid().safeParse(reminderId).success) {
    return NextResponse.json({ error: "Invalid reminder ID" }, { status: 400 });
  }

  const deleted = await withUserDb(auth.user.id, (tx) =>
    tx.reminder.deleteMany({
      where: { id: reminderId, userId: auth.user.id },
    })
  );

  if (deleted.count === 0) {
    return NextResponse.json({ error: "Reminder not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
