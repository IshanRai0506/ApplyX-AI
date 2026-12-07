import { NextResponse, type NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createApplicationSchema } from "@/lib/validations/application";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim();

  const data = await withUserDb(auth.user.id, async (tx) => {
    const applications = await tx.application.findMany({
      where: {
        userId: auth.user.id,
        ...(statusFilter && statusFilter !== "ALL"
          ? { status: statusFilter as never }
          : {}),
        ...(q
          ? {
              OR: [
                { company: { contains: q, mode: "insensitive" } },
                { jobTitle: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: "desc" },
      include: {
        resumeVersion: { select: { id: true, title: true, templateId: true } },
        coverLetter: { select: { id: true, title: true } },
        _count: { select: { notes: true, answers: true, reminders: true } },
      },
    });

    const allApps = await tx.application.findMany({
      where: { userId: auth.user.id },
      select: { status: true, createdAt: true, submittedAt: true },
    });

    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const total = allApps.length;
    const thisWeek = allApps.filter((a) => a.createdAt >= weekAgo).length;
    const submitted = allApps.filter((a) =>
      ["SUBMITTED", "ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED"].includes(a.status)
    ).length;
    const interviews = allApps.filter((a) => a.status === "INTERVIEW").length;
    const offers = allApps.filter((a) => a.status === "OFFER").length;
    const rejections = allApps.filter((a) => a.status === "REJECTED").length;

    return {
      applications,
      analytics: {
        total,
        thisWeek,
        submitted,
        interviews,
        offers,
        rejections,
        interviewRate: submitted > 0 ? Math.round((interviews / submitted) * 100) : 0,
        offerRate: submitted > 0 ? Math.round((offers / submitted) * 100) : 0,
      },
    };
  });

  return NextResponse.json(data);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = createApplicationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid application data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (parsed.data.status === "SUBMITTED") {
    return NextResponse.json(
      { error: "Use the explicit confirmation workflow to mark an application as SUBMITTED." },
      { status: 400 }
    );
  }

  const created = await withUserDb(auth.user.id, async (tx) => {
    if (parsed.data.jobId && !parsed.data.allowDuplicate) {
      const existing = await tx.application.findFirst({
        where: { userId: auth.user.id, jobId: parsed.data.jobId },
      });
      if (existing) {
        return { duplicate: true as const, existing };
      }
    }

    const app = await tx.application.create({
      data: {
        userId: auth.user.id,
        jobId: parsed.data.jobId ?? null,
        company: parsed.data.company,
        jobTitle: parsed.data.jobTitle,
        applicationUrl: parsed.data.applicationUrl || null,
        status: parsed.data.status,
        method: parsed.data.method,
        recruiterName: parsed.data.recruiterName ?? null,
        recruiterEmail: parsed.data.recruiterEmail || null,
      },
    });

    await tx.applicationEvent.create({
      data: {
        userId: auth.user.id,
        applicationId: app.id,
        toStatus: app.status,
        summary: `Application created with status ${app.status}.`,
      },
    });

    return { duplicate: false as const, app };
  });

  if (created.duplicate) {
    return NextResponse.json(
      {
        error: "An application for this job already exists.",
        code: "DUPLICATE_APPLICATION",
        existingApplicationId: created.existing.id,
      },
      { status: 409 }
    );
  }

  return NextResponse.json({ application: created.app }, { status: 201 });
}
