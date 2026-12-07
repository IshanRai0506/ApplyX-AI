import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";

const createReminderSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional().nullable(),
  dueAt: z.string().datetime(),
  applicationId: z.string().uuid().optional().nullable(),
});

const patchReminderSchema = z.object({
  id: z.string().uuid(),
  completed: z.boolean(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const reminders = await withUserDb(auth.user.id, (tx) =>
    tx.reminder.findMany({
      where: { userId: auth.user.id },
      orderBy: [{ completed: "asc" }, { dueAt: "asc" }],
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
    return NextResponse.json({ error: "Invalid reminder data" }, { status: 400 });
  }

  const reminder = await withUserDb(auth.user.id, (tx) =>
    tx.reminder.create({
      data: {
        userId: auth.user.id,
        applicationId: parsed.data.applicationId ?? null,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        dueAt: new Date(parsed.data.dueAt),
      },
    })
  );

  return NextResponse.json({ reminder }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = patchReminderSchema.safeParse(body);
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
