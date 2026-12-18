import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { applicationNoteSchema } from "@/lib/validations/application";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid application ID" }, { status: 400 });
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
    const application = await tx.application.findFirst({
      where: { id, userId: auth.user.id },
      select: { id: true },
    });
    if (!application) return null;

    return tx.applicationNote.create({
      data: {
        userId: auth.user.id,
        applicationId: application.id,
        content: parsed.data.content,
      },
    });
  });

  if (!note) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  return NextResponse.json({ note }, { status: 201 });
}
