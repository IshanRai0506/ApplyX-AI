import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { applicationNoteSchema } from "@/lib/validations/application";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; noteId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id, noteId } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid application ID" }, { status: 400 });
  }
  if (!z.string().uuid().safeParse(noteId).success) {
    return NextResponse.json({ error: "Invalid note ID" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = applicationNoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid note payload" },
      { status: 400 }
    );
  }

  const note = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.applicationNote.findFirst({
      where: {
        id: noteId,
        applicationId: id,
        userId: auth.user.id,
      },
      select: { id: true },
    });
    if (!existing) return null;

    return tx.applicationNote.update({
      where: { id: existing.id },
      data: { content: parsed.data.content },
    });
  });

  if (!note) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  return NextResponse.json({ note });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string; noteId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id, noteId } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid application ID" }, { status: 400 });
  }
  if (!z.string().uuid().safeParse(noteId).success) {
    return NextResponse.json({ error: "Invalid note ID" }, { status: 400 });
  }

  const deleted = await withUserDb(auth.user.id, (tx) =>
    tx.applicationNote.deleteMany({
      where: {
        id: noteId,
        applicationId: id,
        userId: auth.user.id,
      },
    })
  );

  if (deleted.count === 0) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
