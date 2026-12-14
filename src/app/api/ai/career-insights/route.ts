import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { careerInsightsOutputSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, AiServiceError, runStructuredAi } from "@/services/ai/client";
import { redactCandidateProfileForAi } from "@/services/ai/pii-redaction";

const insightsReqSchema = z.object({
  aiConsent: z.boolean().optional(),
  localOnly: z.boolean().optional(),
});

function buildDeterministicCareerInsights(
  profile: {
    skills: Array<{ name: string }>;
    experiences: Array<{ title: string; company: string }>;
    preferences?: { preferredTitles?: string[] } | null;
  },
  jobs: Array<{ id: string; title: string; company: string; skills: string[] }>
) {
  const candidateSkills = new Set(profile.skills.map((s) => s.name.toLowerCase()));
  const targetRoles =
    profile.preferences?.preferredTitles && profile.preferences.preferredTitles.length > 0
      ? profile.preferences.preferredTitles.slice(0, 4)
      : profile.experiences[0]
      ? [profile.experiences[0].title]
      : ["Software Engineer"];

  const strengths = profile.skills.slice(0, 5).map((s) => s.name);

  const scoredJobs = jobs
    .map((job) => {
      const matched = job.skills.filter((s) => candidateSkills.has(s.toLowerCase()));
      const missing = job.skills.filter((s) => !candidateSkills.has(s.toLowerCase()));
      return { job, matched, missing };
    })
    .sort((a, b) => b.matched.length - a.matched.length);

  const missingPool = Array.from(
    new Set(scoredJobs.flatMap((item) => item.missing))
  ).slice(0, 6);

  return {
    targetRoles,
    strengths: strengths.length > 0 ? strengths : ["Complete your profile skills for stronger matching"],
    skillGaps: missingPool,
    actionPlan: [
      missingPool.length > 0
        ? `Build or document hands-on experience in ${missingPool.slice(0, 3).join(", ")}.`
        : "Keep your verified experience and project metrics up to date.",
      "Tailor your resume summary and top bullet points to each target job description.",
    ],
    jobRecommendations: scoredJobs.slice(0, 5).map(({ job, matched }) => ({
      jobId: job.id,
      title: job.title,
      company: job.company,
      fitReason:
        matched.length > 0
          ? `Matches your verified skills in ${matched.slice(0, 4).join(", ")}.`
          : `Aligned with target role ${job.title}.`,
      priority: matched.length >= 3 ? ("HIGH" as const) : ("MEDIUM" as const),
    })),
  };
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`ai_career_insights:${auth.user.id}`, {
    requests: 15,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = insightsReqSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const context = await withUserDb(auth.user.id, async (tx) => {
    const [profile, jobs] = await Promise.all([
      tx.profile.findUnique({
        where: { userId: auth.user.id },
        include: {
          skills: true,
          experiences: true,
          projects: true,
          educations: true,
          preferences: true,
        },
      }),
      tx.job.findMany({
        where: {
          isExpired: false,
          OR: [{ isPublic: true }, { userId: auth.user.id }],
        },
        orderBy: { createdAt: "desc" },
        take: 15,
        select: {
          id: true,
          title: true,
          company: true,
          location: true,
          workMode: true,
          skills: true,
        },
      }),
    ]);
    return { profile, jobs };
  });

  if (!context.profile) {
    return NextResponse.json({ error: "Candidate profile not found." }, { status: 400 });
  }

  if (parsed.data.localOnly) {
    const insights = buildDeterministicCareerInsights(context.profile, context.jobs);
    return NextResponse.json({
      insights,
      provider: "deterministic",
      isFallback: true,
      notice: "Generated locally from your saved profile without sending data externally.",
    });
  }

  if (!hasExternalAiConsent(request, parsed.data.aiConsent, auth.user)) {
    return NextResponse.json(
      {
        error:
          "Explicit user consent is required before sending your profile information to an external AI provider.",
        code: "AI_CONSENT_REQUIRED",
      },
      { status: 403 }
    );
  }

  const redactedProfile = redactCandidateProfileForAi(context.profile);

  try {
    const { data, provider } = await runStructuredAi({
      userId: auth.user.id,
      service: "career_insights",
      schema: careerInsightsOutputSchema,
      temperature: 0.25,
      systemPrompt: `Provide factual career recommendations, skill-gap analysis, and personalized job recommendations grounded strictly in CANDIDATE and AVAILABLE_JOBS.
RULES:
1. Never invent candidate skills, experience, or job IDs not present in AVAILABLE_JOBS.
2. Only recommend jobIds from AVAILABLE_JOBS.
Return JSON: { targetRoles: string[], strengths: string[], skillGaps: string[], actionPlan: string[], jobRecommendations: [{ jobId, title, company, fitReason, priority: "HIGH"|"MEDIUM"|"LOW" }] }.`,
      userPrompt: `CANDIDATE: ${JSON.stringify(redactedProfile)}\nPREFERRED_TITLES: ${JSON.stringify(
        context.profile.preferences?.preferredTitles ?? []
      )}\nAVAILABLE_JOBS: ${JSON.stringify(context.jobs)}`,
    });

    return NextResponse.json({
      insights: data,
      provider,
      isFallback: false,
      notice: null,
    });
  } catch (err) {
    if (err instanceof AiNotConfiguredError || err instanceof AiServiceError) {
      const insights = buildDeterministicCareerInsights(context.profile, context.jobs);
      return NextResponse.json({
        insights,
        provider: "deterministic",
        isFallback: true,
        notice: `${err.message} Generated deterministic career & job recommendations instead.`,
      });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate career insights." },
      { status: 500 }
    );
  }
}
