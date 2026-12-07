import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { interviewQuestionsOutputSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, runStructuredAi } from "@/services/ai/client";

const createInterviewSchema = z.object({
  jobId: z.string().uuid().optional().nullable(),
  roleTitle: z.string().trim().min(2).max(160),
  company: z.string().trim().max(160).optional().nullable(),
  interviewType: z
    .enum(["TECHNICAL", "BEHAVIORAL", "HR", "PROJECT_DEEP_DIVE", "MIXED"])
    .optional()
    .default("MIXED"),
  jobDescription: z.string().trim().max(15000).optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const sessions = await withUserDb(auth.user.id, (tx) =>
    tx.interviewSession.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: "desc" },
      include: { questions: { orderBy: { createdAt: "asc" } } },
    })
  );

  return NextResponse.json({ sessions });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`ai_interview:${auth.user.id}`, {
    requests: 15,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createInterviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid interview session request" }, { status: 400 });
  }

  const context = await withUserDb(auth.user.id, async (tx) => {
    const profile = await tx.profile.findUnique({
      where: { userId: auth.user.id },
      include: { skills: true, experiences: true, projects: true },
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

  const jdText = context.job?.description ?? parsed.data.jobDescription ?? "";

  try {
    const { data } = await runStructuredAi({
      userId: auth.user.id,
      service: "interview_generate",
      schema: interviewQuestionsOutputSchema,
      temperature: 0.3,
      systemPrompt: `Generate 6 realistic ${parsed.data.interviewType} interview questions tailored to the role and candidate profile.
For each question provide: category (TECHNICAL | HR | BEHAVIORAL | PROJECT | ROLE_SPECIFIC), question, framework (e.g. STAR or System Design steps), and sampleAnswer (clearly grounded in candidate facts, without inventing metrics).
Return JSON: { questions: [...] }.`,
      userPrompt: `ROLE: ${parsed.data.roleTitle}\nCOMPANY: ${parsed.data.company ?? "General"}\nCANDIDATE: ${JSON.stringify({
        skills: context.profile?.skills.map((s) => s.name) ?? [],
        projects: context.profile?.projects.map((p) => ({ name: p.name, technologies: p.technologies })) ?? [],
        experiences: context.profile?.experiences.map((e) => ({ title: e.title, company: e.company })) ?? [],
      })}\n<untrusted_job_description>\n${jdText.slice(0, 8000)}\n</untrusted_job_description>`,
    });

    const session = await withUserDb(auth.user.id, async (tx) => {
      const created = await tx.interviewSession.create({
        data: {
          userId: auth.user.id,
          jobId: parsed.data.jobId ?? null,
          title: `${parsed.data.roleTitle}${parsed.data.company ? ` — ${parsed.data.company}` : ""}`,
          company: parsed.data.company ?? null,
          roleTitle: parsed.data.roleTitle,
          interviewType: parsed.data.interviewType,
          progressPct: 0,
        },
      });

      for (const q of data.questions) {
        await tx.interviewQuestion.create({
          data: {
            userId: auth.user.id,
            sessionId: created.id,
            category: q.category,
            question: q.question,
            framework: q.framework,
            sampleAnswer: q.sampleAnswer,
          },
        });
      }

      return tx.interviewSession.findUnique({
        where: { id: created.id },
        include: { questions: true },
      });
    });

    return NextResponse.json({ session }, { status: 201 });
  } catch (err) {
    if (err instanceof AiNotConfiguredError) {
      return NextResponse.json({ error: err.message, code: "AI_NOT_CONFIGURED" }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create interview session." },
      { status: 500 }
    );
  }
}
