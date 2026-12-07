import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { interviewFeedbackOutputSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, runStructuredAi } from "@/services/ai/client";

const feedbackReqSchema = z.object({
  questionId: z.string().uuid(),
  userAnswer: z.string().trim().min(10, "Please write at least 10 characters for feedback.").max(5000),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = feedbackReqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid answer submission" }, { status: 400 });
  }

  const questionRecord = await withUserDb(auth.user.id, (tx) =>
    tx.interviewQuestion.findFirst({
      where: { id: parsed.data.questionId, userId: auth.user.id },
    })
  );

  if (!questionRecord) {
    return NextResponse.json({ error: "Interview question not found" }, { status: 404 });
  }

  try {
    const { data: feedback } = await runStructuredAi({
      userId: auth.user.id,
      service: "interview_feedback",
      schema: interviewFeedbackOutputSchema,
      temperature: 0.2,
      systemPrompt: `Evaluate the candidate's mock interview answer constructively.
Return JSON: { score (1-10), strengths (string[]), improvements (string[]), feedbackSummary (string) }.`,
      userPrompt: `QUESTION (${questionRecord.category}): ${questionRecord.question}\nFRAMEWORK: ${
        questionRecord.framework ?? "Clear structured response"
      }\n<untrusted_user_input>\n${parsed.data.userAnswer}\n</untrusted_user_input>`,
    });

    const formattedFeedback = `${feedback.feedbackSummary}\n\nStrengths: ${feedback.strengths.join(
      "; "
    )}\nImprovements: ${feedback.improvements.join("; ")}`;

    const updated = await withUserDb(auth.user.id, async (tx) => {
      const q = await tx.interviewQuestion.update({
        where: { id: questionRecord.id },
        data: {
          userAnswer: parsed.data.userAnswer,
          aiFeedback: formattedFeedback,
          score: feedback.score,
          isPracticed: true,
        },
      });

      const allQuestions = await tx.interviewQuestion.findMany({
        where: { sessionId: questionRecord.sessionId, userId: auth.user.id },
      });
      const practiced = allQuestions.filter((item) => item.isPracticed).length;
      const progressPct = Math.round((practiced / Math.max(1, allQuestions.length)) * 100);

      await tx.interviewSession.update({
        where: { id: questionRecord.sessionId },
        data: { progressPct },
      });

      return { question: q, progressPct };
    });

    return NextResponse.json({ ...updated, feedback });
  } catch (err) {
    if (err instanceof AiNotConfiguredError) {
      return NextResponse.json({ error: err.message, code: "AI_NOT_CONFIGURED" }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to evaluate answer." },
      { status: 500 }
    );
  }
}
