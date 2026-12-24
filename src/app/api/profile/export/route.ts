import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const data = await withUserDb(auth.user.id, async (tx) => {
    const [profile, applications, coverLetters, resumeVersions, interviewSessions] =
      await Promise.all([
        tx.profile.findUnique({
          where: { userId: auth.user.id },
          include: {
            educations: true,
            experiences: true,
            projects: true,
            certifications: true,
            skills: true,
            preferences: true,
            resumes: {
              select: {
                id: true,
                title: true,
                fileName: true,
                isMaster: true,
                isVerified: true,
                parseStatus: true,
                createdAt: true,
              },
            },
          },
        }),
        tx.application.findMany({
          where: { userId: auth.user.id },
          include: { notes: true, answers: true, events: true },
        }),
        tx.coverLetter.findMany({ where: { userId: auth.user.id } }),
        tx.resumeVersion.findMany({ where: { userId: auth.user.id } }),
        tx.interviewSession.findMany({
          where: { userId: auth.user.id },
          include: { questions: true },
        }),
      ]);

    return {
      exportedAt: new Date().toISOString(),
      userId: auth.user.id,
      email: auth.user.email,
      profile,
      applications,
      coverLetters,
      resumeVersions,
      interviewSessions,
    };
  });

  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="applyx-ai-data-export.json"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
