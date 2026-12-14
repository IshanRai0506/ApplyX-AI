import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { applicationAnswerOutputSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, AiServiceError, runStructuredAi } from "@/services/ai/client";
import { buildDeterministicApplicationAnswer } from "@/services/ai/fallbacks";
import { redactCandidateProfileForAi, redactTextPii } from "@/services/ai/pii-redaction";

const answerRequestSchema = z.object({
  question: z.string().trim().min(3).max(500),
  jobId: z.string().uuid().optional().nullable(),
  applicationId: z.string().uuid().optional().nullable(),
  tone: z.enum(["PROFESSIONAL", "CONCISE", "DETAILED", "CONFIDENT"]).optional().default("PROFESSIONAL"),
  action: z.enum(["GENERATE", "SHORTEN", "EXPAND"]).optional().default("GENERATE"),
  existingAnswer: z.string().trim().max(4000).optional(),
  aiConsent: z.boolean().optional(),
  localOnly: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`ai_answer:${auth.user.id}`, {
    requests: 25,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const parsed = answerRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid answer request" }, { status: 400 });
  }

  const context = await withUserDb(auth.user.id, async (tx) => {
    const profile = await tx.profile.findUnique({
      where: { userId: auth.user.id },
      include: { skills: true, experiences: true, projects: true, educations: true },
    });
    const job = parsed.data.jobId
      ? await tx.job.findFirst({
          where: {
            id: parsed.data.jobId,
            OR: [{ isPublic: true }, { userId: auth.user.id }],
          },
        })
      : null;
    return { profile, job };
  });

  if (!context.profile) {
    return NextResponse.json({ error: "Candidate profile not found." }, { status: 400 });
  }

  if (parsed.data.localOnly) {
    const fallback = buildDeterministicApplicationAnswer({
      question: parsed.data.question,
      existingAnswer: parsed.data.existingAnswer,
      tone: parsed.data.tone,
      action: parsed.data.action,
      profile: context.profile,
      job: context.job,
    });
    const saved = await withUserDb(auth.user.id, (tx) =>
      tx.applicationAnswer.create({
        data: {
          userId: auth.user.id,
          applicationId: parsed.data.applicationId ?? null,
          jobId: parsed.data.jobId ?? null,
          question: parsed.data.question,
          answer: fallback.answer,
          tone: parsed.data.tone,
          provenance: "USER_PROVIDED",
          userApproved: false,
        },
      })
    );
    return NextResponse.json({
      answerRecord: saved,
      groundedFactsUsed: fallback.groundedFactsUsed,
      provider: "deterministic",
      isFallback: true,
      notice: "Drafted locally from your saved profile without sending data to external AI providers.",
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
      service: "application_answer",
      schema: applicationAnswerOutputSchema,
      temperature: 0.25,
      systemPrompt: `Draft a truthful job application answer in a ${parsed.data.tone} tone.
Action: ${parsed.data.action}.
RULES:
1. Never invent personal experiences, metrics, or skills.
2. Ground the answer strictly in CANDIDATE_PROFILE.
Return JSON: { answer: string, groundedFactsUsed: string[] }.`,
      userPrompt: `QUESTION: ${redactTextPii(parsed.data.question)}\nEXISTING_ANSWER: ${
        redactTextPii(parsed.data.existingAnswer) || "None"
      }\nTARGET_JOB: ${context.job ? `${context.job.title} at ${context.job.company}` : "General"}\nCANDIDATE_PROFILE: ${JSON.stringify(redactedProfile)}`,
    });

    const saved = await withUserDb(auth.user.id, (tx) =>
      tx.applicationAnswer.create({
        data: {
          userId: auth.user.id,
          applicationId: parsed.data.applicationId ?? null,
          jobId: parsed.data.jobId ?? null,
          question: parsed.data.question,
          answer: data.answer,
          tone: parsed.data.tone,
          provenance: "AI_SUGGESTED",
          userApproved: false,
        },
      })
    );

    return NextResponse.json({
      answerRecord: saved,
      groundedFactsUsed: data.groundedFactsUsed,
      provider,
      isFallback: false,
    });
  } catch (err) {
    if (err instanceof AiNotConfiguredError || err instanceof AiServiceError) {
      const fallback = buildDeterministicApplicationAnswer({
        question: parsed.data.question,
        existingAnswer: parsed.data.existingAnswer,
        tone: parsed.data.tone,
        action: parsed.data.action,
        profile: context.profile,
        job: context.job,
      });

      const saved = await withUserDb(auth.user.id, (tx) =>
        tx.applicationAnswer.create({
          data: {
            userId: auth.user.id,
            applicationId: parsed.data.applicationId ?? null,
            jobId: parsed.data.jobId ?? null,
            question: parsed.data.question,
            answer: fallback.answer,
            tone: parsed.data.tone,
            provenance: "USER_PROVIDED",
            userApproved: false,
          },
        })
      );

      return NextResponse.json({
        answerRecord: saved,
        groundedFactsUsed: fallback.groundedFactsUsed,
        provider: "deterministic",
        isFallback: true,
        notice:
          "Drafted from your saved profile because no live AI provider was available. Please review before submitting.",
      });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate answer." },
      { status: 500 }
    );
  }
}
