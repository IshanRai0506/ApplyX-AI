import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { jobMatchInsightSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, AiServiceError, runStructuredAi } from "@/services/ai/client";
import { redactCandidateProfileForAi, redactTextPii } from "@/services/ai/pii-redaction";
import { calculateJobMatch } from "@/services/matching/matcher";

const matchRequestSchema = z.object({
  jobId: z.string().uuid(),
  localOnly: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = matchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
  }

  const context = await withUserDb(auth.user.id, async (tx) => {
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

    return { profile, job, analysis };
  });

  if (!context.job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const { profile, job, analysis } = context;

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

  let finalExplanation = breakdown.explanation;
  let finalGaps = breakdown.gaps;
  let finalLearningAreas = breakdown.learningAreas;
  let providerUsed = "deterministic";
  let isFallback = true;
  let notice: string | null = null;

  const consentGranted =
    !parsed.data.localOnly && hasExternalAiConsent(request, undefined, auth.user);

  if (!consentGranted) {
    notice =
      "External AI consent not granted; computed weighted compatibility and skill gaps locally.";
  } else {
    try {
      const redactedProfile = redactCandidateProfileForAi(profile ?? {});
      const { data: aiInsight, provider } = await runStructuredAi({
        userId: auth.user.id,
        service: "job_match_insight",
        schema: jobMatchInsightSchema,
        temperature: 0.2,
        systemPrompt: `Provide a concise, factual job compatibility explanation and skill-gap analysis grounded strictly in CANDIDATE and MATCH_BASELINE.
Never invent candidate skills or experience.
Return JSON: { explanation: string, skillGaps: string[], learningAreas: string[] }.`,
        userPrompt: `JOB: ${job.title} at ${job.company}\nMATCH_BASELINE: ${JSON.stringify({
          overallScore: breakdown.overallScore,
          matchedSkills: breakdown.matchedSkills,
          missingSkills: breakdown.missingSkills,
        })}\nCANDIDATE: ${JSON.stringify(redactedProfile)}\n<untrusted_job_description>\n${redactTextPii(
          job.description
        ).slice(0, 6000)}\n</untrusted_job_description>`,
      });

      finalExplanation = aiInsight.explanation;
      if (aiInsight.skillGaps.length > 0) finalGaps = aiInsight.skillGaps;
      if (aiInsight.learningAreas.length > 0) finalLearningAreas = aiInsight.learningAreas;
      providerUsed = provider;
      isFallback = false;
    } catch (err) {
      notice =
        err instanceof AiNotConfiguredError || err instanceof AiServiceError
          ? `${err.message} Showing deterministic compatibility breakdown.`
          : "AI explanation unavailable; showing deterministic compatibility breakdown.";
    }
  }

  const savedMatch = await withUserDb(auth.user.id, (tx) =>
    tx.jobMatch.upsert({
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
        gaps: finalGaps,
        learningAreas: finalLearningAreas,
        explanation: finalExplanation,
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
        gaps: finalGaps,
        learningAreas: finalLearningAreas,
        explanation: finalExplanation,
        weightsUsed: breakdown.weightsUsed as object,
      },
    })
  );

  return NextResponse.json({
    match: savedMatch,
    provider: providerUsed,
    isFallback,
    notice,
  });
}
