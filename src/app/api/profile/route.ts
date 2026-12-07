import { NextResponse, type NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { profileUpdateSchema } from "@/lib/validations/profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const profile = await withUserDb(auth.user.id, async (tx) => {
      let existing = await tx.profile.findUnique({
        where: { userId: auth.user.id },
        include: {
          educations: { orderBy: { displayOrder: "asc" } },
          experiences: { orderBy: { displayOrder: "asc" } },
          projects: { orderBy: { displayOrder: "asc" } },
          certifications: { orderBy: { displayOrder: "asc" } },
          skills: { orderBy: { displayOrder: "asc" } },
          preferences: true,
          resumes: { orderBy: { createdAt: "desc" } },
        },
      });

      if (!existing) {
        await tx.profile.create({
          data: {
            userId: auth.user.id,
            email: auth.user.email,
          },
        });
        existing = await tx.profile.findUnique({
          where: { userId: auth.user.id },
          include: {
            educations: { orderBy: { displayOrder: "asc" } },
            experiences: { orderBy: { displayOrder: "asc" } },
            projects: { orderBy: { displayOrder: "asc" } },
            certifications: { orderBy: { displayOrder: "asc" } },
            skills: { orderBy: { displayOrder: "asc" } },
            preferences: true,
            resumes: { orderBy: { createdAt: "desc" } },
          },
        });
      }

      return existing;
    });

    return NextResponse.json({ profile });
  } catch (err) {
    logger.error("Failed to fetch profile", {
      userId: auth.user.id,
      error: err instanceof Error ? err.message : "Unknown",
    });
    return NextResponse.json(
      { error: "Unable to load profile. Check database configuration." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid profile data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const updated = await withUserDb(auth.user.id, async (tx) => {
      const existing = await tx.profile.findUnique({ where: { userId: auth.user.id } });
      if (!existing) {
        return tx.profile.create({
          data: {
            userId: auth.user.id,
            email: auth.user.email,
            ...parsed.data,
          },
        });
      }
      return tx.profile.update({
        where: { userId: auth.user.id },
        data: parsed.data,
      });
    });

    return NextResponse.json({ profile: updated });
  } catch (err) {
    logger.error("Failed to update profile", {
      userId: auth.user.id,
      error: err instanceof Error ? err.message : "Unknown",
    });
    return NextResponse.json({ error: "Failed to update profile." }, { status: 500 });
  }
}

export async function DELETE() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    // 1. Delete user's storage objects if admin client is configured
    const admin = createSupabaseAdminClient();
    const resumes = await withUserDb(auth.user.id, (tx) =>
      tx.resume.findMany({
        where: { userId: auth.user.id },
        select: { storagePath: true },
      })
    );

    if (admin) {
      const paths = resumes.map((r) => r.storagePath).filter((p): p is string => Boolean(p));
      if (paths.length > 0) {
        await admin.storage.from("resumes").remove(paths);
      }
    }

    // 2. Delete user-owned records from PostgreSQL
    await withUserDb(auth.user.id, async (tx) => {
      await tx.aiUsageLog.deleteMany({ where: { userId: auth.user.id } });
      await tx.generatedDocument.deleteMany({ where: { userId: auth.user.id } });
      await tx.interviewSession.deleteMany({ where: { userId: auth.user.id } });
      await tx.application.deleteMany({ where: { userId: auth.user.id } });
      await tx.coverLetter.deleteMany({ where: { userId: auth.user.id } });
      await tx.resumeVersion.deleteMany({ where: { userId: auth.user.id } });
      await tx.savedJob.deleteMany({ where: { userId: auth.user.id } });
      await tx.jobMatch.deleteMany({ where: { userId: auth.user.id } });
      await tx.jobAnalysis.deleteMany({ where: { userId: auth.user.id } });
      await tx.job.deleteMany({ where: { userId: auth.user.id } });
      await tx.profile.deleteMany({ where: { userId: auth.user.id } });
    });

    // 3. Delete Supabase Auth user & sign out
    if (admin) {
      await admin.auth.admin.deleteUser(auth.user.id);
    }
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      await supabase.auth.signOut();
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    logger.error("Account deletion failed", {
      userId: auth.user.id,
      error: err instanceof Error ? err.message : "Unknown",
    });
    return NextResponse.json({ error: "Failed to delete account." }, { status: 500 });
  }
}
