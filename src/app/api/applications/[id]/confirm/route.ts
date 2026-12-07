import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { confirmSubmissionSchema } from "@/lib/validations/application";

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
  const parsed = confirmSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Explicit confirmation is required to mark an application as Submitted." },
      { status: 400 }
    );
  }

  const now = new Date();

  const updated = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.application.findFirst({
      where: { id, userId: auth.user.id },
    });
    if (!existing) return null;

    const app = await tx.application.update({
      where: { id: existing.id },
      data: {
        status: "SUBMITTED",
        userConfirmed: true,
        confirmedAt: now,
        submittedAt: now,
        externalRefId: parsed.data.externalRefId ?? existing.externalRefId,
      },
    });

    await tx.applicationEvent.create({
      data: {
        userId: auth.user.id,
        applicationId: app.id,
        fromStatus: existing.status,
        toStatus: "SUBMITTED",
        summary: "User explicitly confirmed external application submission.",
      },
    });

    if (parsed.data.notes) {
      await tx.applicationNote.create({
        data: {
          userId: auth.user.id,
          applicationId: app.id,
          content: parsed.data.notes,
        },
      });
    }

    return app;
  });

  if (!updated) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  return NextResponse.json({ application: updated });
}
