import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { calculateJobMatch } from "@/services/matching/matcher";

const matchRequestSchema = z.object({
  jobId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = matchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
  }

  const result = await withUserDb(auth.user.id, async (tx) => {
    const [profile, job, analysis] = await Promise.all([
      tx.profile.findUnique({
        where: { userId: auth.user.id },
        include: {
          skills: true,
          educations: true,
          experiences: true,
          projects: true,
        },
      }),
      tx.job.findFirst({
        where: {
          id: parsed.data.jobId,
          OR: [{ isPublic: true }, { userId: auth.user.id }],
        },
      }),
      tx.jobAnalysis.findUnique({
        where: { userId_jobId: { userId: auth.user.id, jobId: parsed.data.jobId } },
      }),
    ]);

    if (!job) return { notFound: true as const };

    const breakdown = calculateJobMatch(
      {
        summary: profile?.summary,
        skills: profile?.skills ?? [],
        educations: profile?.educations ?? [],
        experiences: profile?.experiences ?? [],
        projects: profile?.projects ?? [],
      },
      {
        title: job.title,
        description: job.description,
        skills: job.skills,
        experienceLevel: job.experienceLevel,
        technicalSkills: analysis?.technicalSkills ?? [],
        softSkills: analysis?.softSkills ?? [],
        requiredQualifications: analysis?.requiredQualifications ?? [],
        keywords: analysis?.keywords ?? [],
        educationRequirements: analysis?.educationRequirements ?? null,
      }
    );

    const savedMatch = await tx.jobMatch.upsert({
      where: { userId_jobId: { userId: auth.user.id, jobId: job.id } },
      update: {
        overallScore: breakdown.overallScore,
        technicalSkillScore: breakdown.technicalSkillScore,
        educationScore: breakdown.educationScore,
        experienceScore: breakdown.experienceScore,
        projectScore: breakdown.projectScore,
        keywordScore: breakdown.keywordScore,
        matchedSkills: breakdown.matchedSkills,
        missingSkills: breakdown.missingSkills,
        relevantProjects: breakdown.relevantProjects,
        relevantExperiences: breakdown.relevantExperiences,
        gaps: breakdown.gaps,
        learningAreas: breakdown.learningAreas,
        explanation: breakdown.explanation,
        weightsUsed: breakdown.weightsUsed as object,
      },
      create: {
        userId: auth.user.id,
        jobId: job.id,
        overallScore: breakdown.overallScore,
        technicalSkillScore: breakdown.technicalSkillScore,
        educationScore: breakdown.educationScore,
        experienceScore: breakdown.experienceScore,
        projectScore: breakdown.projectScore,
        keywordScore: breakdown.keywordScore,
        matchedSkills: breakdown.matchedSkills,
        missingSkills: breakdown.missingSkills,
        relevantProjects: breakdown.relevantProjects,
        relevantExperiences: breakdown.relevantExperiences,
        gaps: breakdown.gaps,
        learningAreas: breakdown.learningAreas,
        explanation: breakdown.explanation,
        weightsUsed: breakdown.weightsUsed as object,
      },
    });

    return { notFound: false as const, match: savedMatch };
  });

  if (result.notFound) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({ match: result.match });
}
