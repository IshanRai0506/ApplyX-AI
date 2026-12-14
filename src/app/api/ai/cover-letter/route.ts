import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { coverLetterOutputSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, AiServiceError, runStructuredAi } from "@/services/ai/client";
import { buildDeterministicCoverLetter } from "@/services/ai/fallbacks";
import { redactCandidateProfileForAi, redactTextPii } from "@/services/ai/pii-redaction";

const coverLetterReqSchema = z.object({
  jobId: z.string().uuid().optional(),
  company: z.string().trim().min(1).max(160),
  roleTitle: z.string().trim().min(1).max(160),
  jobDescription: z.string().trim().max(20000).optional(),
  userInstructions: z.string().trim().max(1000).optional(),
  tone: z.enum(["PROFESSIONAL", "ENTHUSIASTIC", "CONCISE", "TECHNICAL"]).optional().default("PROFESSIONAL"),
  aiConsent: z.boolean().optional(),
  localOnly: z.boolean().optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const coverLetters = await withUserDb(auth.user.id, (tx) =>
    tx.coverLetter.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: "desc" },
    })
  );

  return NextResponse.json({ coverLetters });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`ai_cover:${auth.user.id}`, {
    requests: 15,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const parsed = coverLetterReqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cover letter request" }, { status: 400 });
  }

  const profile = await withUserDb(auth.user.id, (tx) =>
    tx.profile.findUnique({
      where: { userId: auth.user.id },
      include: { skills: true, experiences: true, projects: true, educations: true },
    })
  );

  if (!profile) {
    return NextResponse.json({ error: "Candidate profile not found." }, { status: 400 });
  }

  if (parsed.data.localOnly) {
    const fallback = buildDeterministicCoverLetter({
      profile,
      company: parsed.data.company,
      roleTitle: parsed.data.roleTitle,
      userInstructions: parsed.data.userInstructions,
      tone: parsed.data.tone,
    });
    const saved = await withUserDb(auth.user.id, (tx) =>
      tx.coverLetter.create({
        data: {
          userId: auth.user.id,
          jobId: parsed.data.jobId ?? null,
          title: `${parsed.data.roleTitle} — ${parsed.data.company}`,
          company: parsed.data.company,
          roleTitle: parsed.data.roleTitle,
          content: fallback.content,
          userInstructions: parsed.data.userInstructions ?? null,
          tone: parsed.data.tone,
        },
      })
    );
    return NextResponse.json(
      {
        coverLetter: saved,
        provider: "deterministic",
        isFallback: true,
        notice: "Drafted locally from your saved profile without sending data to external AI providers.",
      },
      { status: 201 }
    );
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

  const redactedProfile = redactCandidateProfileForAi(profile);

  try {
    const { data, provider } = await runStructuredAi({
      userId: auth.user.id,
      service: "cover_letter",
      schema: coverLetterOutputSchema,
      temperature: 0.3,
      systemPrompt: `Write a personalized, factual cover letter in a ${parsed.data.tone} tone.
RULES:
1. Ground every skill, project, degree, and experience strictly in CANDIDATE_PROFILE.
2. Never fabricate company research, personal referrals, or unverified metrics.
Return JSON with keys: subject (optional string), content (full cover letter text).`,
      userPrompt: `CANDIDATE: ${JSON.stringify(redactedProfile)}\nCOMPANY: ${parsed.data.company}\nROLE: ${parsed.data.roleTitle}\nUSER_INSTRUCTIONS: ${
        redactTextPii(parsed.data.userInstructions) || "None"
      }\n<untrusted_job_description>\n${redactTextPii(parsed.data.jobDescription).slice(0, 10000)}\n</untrusted_job_description>`,
    });

    const saved = await withUserDb(auth.user.id, (tx) =>
      tx.coverLetter.create({
        data: {
          userId: auth.user.id,
          jobId: parsed.data.jobId ?? null,
          title: `${parsed.data.roleTitle} — ${parsed.data.company}`,
          company: parsed.data.company,
          roleTitle: parsed.data.roleTitle,
          content: data.content,
          userInstructions: parsed.data.userInstructions ?? null,
          tone: parsed.data.tone,
        },
      })
    );

    return NextResponse.json(
      { coverLetter: saved, provider, isFallback: false },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AiNotConfiguredError || err instanceof AiServiceError) {
      const fallback = buildDeterministicCoverLetter({
        profile,
        company: parsed.data.company,
        roleTitle: parsed.data.roleTitle,
        userInstructions: parsed.data.userInstructions,
        tone: parsed.data.tone,
      });

      const saved = await withUserDb(auth.user.id, (tx) =>
        tx.coverLetter.create({
          data: {
            userId: auth.user.id,
            jobId: parsed.data.jobId ?? null,
            title: `${parsed.data.roleTitle} — ${parsed.data.company}`,
            company: parsed.data.company,
            roleTitle: parsed.data.roleTitle,
            content: fallback.content,
            userInstructions: parsed.data.userInstructions ?? null,
            tone: parsed.data.tone,
          },
        })
      );

      return NextResponse.json(
        {
          coverLetter: saved,
          provider: "deterministic",
          isFallback: true,
          notice:
            "Drafted using your saved profile because no live AI provider was available. Please review and customize before sending.",
        },
        { status: 201 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate cover letter." },
      { status: 500 }
    );
  }
}
