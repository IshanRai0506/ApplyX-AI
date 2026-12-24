import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { updateApplicationSchema } from "@/lib/validations/application";
import { validateStatusTransition } from "@/services/applications/status";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid application ID" }, { status: 400 });
  }

  const application = await withUserDb(auth.user.id, (tx) =>
    tx.application.findFirst({
      where: { id, userId: auth.user.id },
      include: {
        job: true,
        resumeVersion: true,
        coverLetter: true,
        notes: { orderBy: { createdAt: "desc" } },
        answers: { orderBy: { createdAt: "asc" } },
        events: { orderBy: { createdAt: "desc" } },
        reminders: { orderBy: { dueAt: "asc" } },
      },
    })
  );

  if (!application) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  return NextResponse.json({ application });
}

export async function PATCH(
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
  const parsed = updateApplicationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.application.findFirst({
      where: { id, userId: auth.user.id },
    });
    if (!existing) return { notFound: true as const };

    if (parsed.data.status && parsed.data.status !== existing.status) {
      if (parsed.data.status === "SUBMITTED" && !existing.userConfirmed) {
        return {
          invalidTransition:
            "Use POST /api/applications/[id]/confirm with explicit user confirmation to mark an application Submitted.",
        };
      }
      const check = validateStatusTransition({
        from: existing.status,
        to: parsed.data.status,
        userConfirmed: existing.userConfirmed,
      });
      if (!check.valid) {
        return { invalidTransition: check.error };
      }
    }

    if (parsed.data.resumeVersionId) {
      const rv = await tx.resumeVersion.findFirst({
        where: { id: parsed.data.resumeVersionId, userId: auth.user.id },
        select: { id: true },
      });
      if (!rv) {
        return { invalidTransition: "Referenced resume version not found." };
      }
    }

    if (parsed.data.coverLetterId) {
      const cl = await tx.coverLetter.findFirst({
        where: { id: parsed.data.coverLetterId, userId: auth.user.id },
        select: { id: true },
      });
      if (!cl) {
        return { invalidTransition: "Referenced cover letter not found." };
      }
    }

    const updated = await tx.application.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.applicationUrl !== undefined
          ? { applicationUrl: parsed.data.applicationUrl || null }
          : {}),
        ...(parsed.data.resumeVersionId !== undefined
          ? { resumeVersionId: parsed.data.resumeVersionId }
          : {}),
        ...(parsed.data.coverLetterId !== undefined
          ? { coverLetterId: parsed.data.coverLetterId }
          : {}),
        ...(parsed.data.recruiterName !== undefined
          ? { recruiterName: parsed.data.recruiterName }
          : {}),
        ...(parsed.data.recruiterEmail !== undefined
          ? { recruiterEmail: parsed.data.recruiterEmail || null }
          : {}),
        ...(parsed.data.interviewAt !== undefined
          ? { interviewAt: parsed.data.interviewAt ? new Date(parsed.data.interviewAt) : null }
          : {}),
      },
    });

    if (parsed.data.status && parsed.data.status !== existing.status) {
      await tx.applicationEvent.create({
        data: {
          userId: auth.user.id,
          applicationId: existing.id,
          fromStatus: existing.status,
          toStatus: parsed.data.status,
          summary: `Status updated from ${existing.status} to ${parsed.data.status}.`,
        },
      });
    }

    if (parsed.data.note) {
      await tx.applicationNote.create({
        data: {
          userId: auth.user.id,
          applicationId: existing.id,
          content: parsed.data.note,
        },
      });
    }

    return { application: updated };
  });

  if ("notFound" in result) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }
  if ("invalidTransition" in result) {
    return NextResponse.json({ error: result.invalidTransition }, { status: 400 });
  }

  return NextResponse.json(result);
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid application ID" }, { status: 400 });
  }

  const deleted = await withUserDb(auth.user.id, (tx) =>
    tx.application.deleteMany({ where: { id, userId: auth.user.id } })
  );

  if (deleted.count === 0) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
