import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";

const autofillReportSchema = z.object({
  applicationId: z.string().uuid(),
  filledCount: z.number().int().min(0).max(200),
  missingCount: z.number().int().min(0).max(200),
  portal: z.string().trim().max(40).optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const data = await withUserDb(auth.user.id, async (tx) => {
    const [profile, applications, resumes] = await Promise.all([
      tx.profile.findUnique({
        where: { userId: auth.user.id },
        select: {
          fullName: true,
          email: true,
          phone: true,
          location: true,
          linkedinUrl: true,
          githubUrl: true,
          portfolioUrl: true,
        },
      }),
      tx.application.findMany({
        where: {
          userId: auth.user.id,
          status: { in: ["PREPARING", "READY_TO_APPLY", "AUTOFILLED", "AWAITING_SUBMISSION"] },
        },
        orderBy: { updatedAt: "desc" },
        take: 15,
        include: {
          coverLetter: { select: { content: true } },
          answers: { select: { question: true, answer: true } },
          resumeVersion: { select: { id: true, title: true, templateId: true } },
        },
      }),
      tx.resume.findMany({
        where: { userId: auth.user.id },
        orderBy: [{ isMaster: "desc" }, { createdAt: "desc" }],
        select: { id: true, title: true, fileName: true, isMaster: true },
      }),
    ]);
    return { profile, applications, resumes };
  });

  const packs = data.applications.map((app) => ({
    applicationId: app.id,
    jobTitle: app.jobTitle,
    company: app.company,
    applicationUrl: app.applicationUrl,
    status: app.status,
    resumeVersion: app.resumeVersion,
    candidate: {
      fullName: data.profile?.fullName ?? "",
      email: data.profile?.email ?? auth.user.email,
      phone: data.profile?.phone ?? "",
      location: data.profile?.location ?? "",
      linkedinUrl: data.profile?.linkedinUrl ?? "",
      githubUrl: data.profile?.githubUrl ?? "",
      portfolioUrl: data.profile?.portfolioUrl ?? "",
    },
    coverLetter: app.coverLetter?.content ?? "",
    answers: app.answers.map((a) => ({ question: a.question, answer: a.answer })),
  }));

  return NextResponse.json({
    connected: true,
    userEmail: auth.user.email,
    packs,
    resumes: data.resumes,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = autofillReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid autofill report" }, { status: 400 });
  }

  const updated = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.application.findFirst({
      where: { id: parsed.data.applicationId, userId: auth.user.id },
    });
    if (!existing) return null;

    const nextStatus =
      existing.status === "READY_TO_APPLY" || existing.status === "PREPARING"
        ? "AUTOFILLED"
        : existing.status;

    const app = await tx.application.update({
      where: { id: existing.id },
      data: { status: nextStatus },
    });

    await tx.applicationEvent.create({
      data: {
        userId: auth.user.id,
        applicationId: app.id,
        fromStatus: existing.status,
        toStatus: nextStatus,
        summary: `Chrome Extension filled ${parsed.data.filledCount} field(s) on ${
          parsed.data.portal ?? "ATS portal"
        }; ${parsed.data.missingCount} required field(s) highlighted for user review.`,
      },
    });

    return app;
  });

  if (!updated) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  return NextResponse.json({ application: updated });
}
