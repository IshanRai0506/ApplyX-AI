import { NextResponse, type NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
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

  const rl = await checkRateLimit(`profile_update:${auth.user.id}`, {
    requests: 30,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many profile updates. Please wait a moment." },
      { status: 429 }
    );
  }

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

  const rl = await checkRateLimit(`account_delete:${auth.user.id}`, {
    requests: 3,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many account deletion requests. Please wait a few minutes." },
      { status: 429 }
    );
  }

  try {
    // 1. Collect user's storage paths and delete all user-owned PostgreSQL records first
    //    so a failed DB transaction never wipes storage files prematurely.
    const admin = createSupabaseAdminClient();
    const paths = await withUserDb(auth.user.id, async (tx) => {
      const resumes = await tx.resume.findMany({
        where: { userId: auth.user.id },
        select: { storagePath: true },
      });

      await tx.aiUsageLog.deleteMany({ where: { userId: auth.user.id } });
      await tx.generatedDocument.deleteMany({ where: { userId: auth.user.id } });
      await tx.interviewSession.deleteMany({ where: { userId: auth.user.id } });
      await tx.notification.deleteMany({ where: { userId: auth.user.id } });
      await tx.reminder.deleteMany({ where: { userId: auth.user.id } });
      await tx.applicationAnswer.deleteMany({ where: { userId: auth.user.id } });
      await tx.application.deleteMany({ where: { userId: auth.user.id } });
      await tx.coverLetter.deleteMany({ where: { userId: auth.user.id } });
      await tx.resumeVersion.deleteMany({ where: { userId: auth.user.id } });
      await tx.savedJob.deleteMany({ where: { userId: auth.user.id } });
      await tx.jobMatch.deleteMany({ where: { userId: auth.user.id } });
      await tx.jobAnalysis.deleteMany({ where: { userId: auth.user.id } });
      await tx.job.deleteMany({ where: { userId: auth.user.id } });
      await tx.profile.deleteMany({ where: { userId: auth.user.id } });

      return resumes
        .map((r) => r.storagePath)
        .filter(
          (p): p is string =>
            typeof p === "string" && p.startsWith(`${auth.user.id}/`) && !p.includes("..")
        );
    });

    // 2. Delete user's private storage objects only after DB deletion succeeded
    if (admin && paths.length > 0) {
      const { error: storageErr } = await admin.storage.from("resumes").remove(paths);
      if (storageErr) {
        logger.error("Failed to remove resume objects during account deletion", {
          userId: auth.user.id,
          count: paths.length,
          error: storageErr.message,
        });
      }
    }

    // 3. Delete Supabase Auth user & check result before signing out
    if (admin) {
      const { error: authDeleteErr } = await admin.auth.admin.deleteUser(auth.user.id);
      if (authDeleteErr) {
        logger.error("Failed to delete Supabase Auth user", {
          userId: auth.user.id,
          error: authDeleteErr.message,
        });
        return NextResponse.json(
          { error: "Profile data was deleted, but authentication removal failed. Please contact support." },
          { status: 500 }
        );
      }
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
