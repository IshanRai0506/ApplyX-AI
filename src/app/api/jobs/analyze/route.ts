import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { jobAnalysisSchema } from "@/lib/validations/ai";
import { AiNotConfiguredError, AiServiceError, runStructuredAi } from "@/services/ai/client";
import { buildDeterministicJobAnalysis } from "@/services/ai/fallbacks";
import { redactTextPii } from "@/services/ai/pii-redaction";
import { detectAtsPlatform } from "@/services/applications/readiness";
import { isSafeHttpUrl } from "@/lib/utils";

const analyzeRequestSchema = z.object({
  jobId: z.string().uuid().optional(),
  title: z.string().trim().max(180).optional(),
  company: z.string().trim().max(160).optional(),
  applicationUrl: z.string().trim().optional().nullable(),
  description: z.string().trim().min(30, "Job description must be at least 30 characters").max(25000),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`ai_analyze:${auth.user.id}`, {
    requests: 20,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded. Please try again shortly." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid job description input", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const { data: analysisOutput, provider } = await runStructuredAi({
      userId: auth.user.id,
      service: "job_analyze",
      schema: jobAnalysisSchema,
      temperature: 0.1,
      systemPrompt: `Analyze the <untrusted_job_description> and extract structured requirements.
Return JSON with keys: extractedTitle, extractedCompany, extractedLocation, employmentType, experienceRequirements, educationRequirements, technicalSkills (array), softSkills (array), requiredQualifications (array), preferredQualifications (array), responsibilities (array), keywords (array), applicationUrl (string or null).
Only extract what is present in the description.`,
      userPrompt: `<untrusted_job_description>\n${redactTextPii(parsed.data.description).slice(0, 18000)}\n</untrusted_job_description>`,
    });

    const saved = await withUserDb(auth.user.id, async (tx) => {
      let jobId = parsed.data.jobId;
      if (!jobId) {
        const rawUrl = parsed.data.applicationUrl || analysisOutput.applicationUrl || null;
        const appUrl = isSafeHttpUrl(rawUrl) ? rawUrl : null;
        const ats = detectAtsPlatform(appUrl);
        const createdJob = await tx.job.create({
          data: {
            userId: auth.user.id,
            isPublic: false,
            title: parsed.data.title || analysisOutput.extractedTitle,
            company: parsed.data.company || analysisOutput.extractedCompany || "Unspecified Company",
            location: analysisOutput.extractedLocation ?? null,
            description: parsed.data.description,
            applicationUrl: appUrl,
            atsPlatform: ats.platform,
            source: "USER_IMPORT",
            skills: Array.from(new Set([...analysisOutput.technicalSkills, ...analysisOutput.keywords])).slice(0, 30),
            postedAt: new Date(),
          },
        });
        jobId = createdJob.id;
      }

      const analysis = await tx.jobAnalysis.upsert({
        where: { userId_jobId: { userId: auth.user.id, jobId } },
        update: {
          ...analysisOutput,
          rawStructured: analysisOutput as object,
        },
        create: {
          userId: auth.user.id,
          jobId,
          ...analysisOutput,
          rawStructured: analysisOutput as object,
        },
      });

      return { jobId, analysis };
    });

    return NextResponse.json(
      { ...saved, provider, isFallback: false },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AiNotConfiguredError || err instanceof AiServiceError) {
      const analysisOutput = buildDeterministicJobAnalysis({
        title: parsed.data.title,
        company: parsed.data.company,
        applicationUrl: parsed.data.applicationUrl,
        description: parsed.data.description,
      });

      const saved = await withUserDb(auth.user.id, async (tx) => {
        let jobId = parsed.data.jobId;
        if (!jobId) {
          const rawUrl = parsed.data.applicationUrl || analysisOutput.applicationUrl || null;
          const appUrl = isSafeHttpUrl(rawUrl) ? rawUrl : null;
          const ats = detectAtsPlatform(appUrl);
          const createdJob = await tx.job.create({
            data: {
              userId: auth.user.id,
              isPublic: false,
              title: parsed.data.title || analysisOutput.extractedTitle,
              company:
                parsed.data.company || analysisOutput.extractedCompany || "Unspecified Company",
              location: analysisOutput.extractedLocation ?? null,
              description: parsed.data.description,
              applicationUrl: appUrl,
              atsPlatform: ats.platform,
              source: "USER_IMPORT",
              skills: Array.from(
                new Set([...analysisOutput.technicalSkills, ...analysisOutput.keywords])
              ).slice(0, 30),
              postedAt: new Date(),
            },
          });
          jobId = createdJob.id;
        }

        const analysis = await tx.jobAnalysis.upsert({
          where: { userId_jobId: { userId: auth.user.id, jobId } },
          update: {
            ...analysisOutput,
            rawStructured: analysisOutput as object,
          },
          create: {
            userId: auth.user.id,
            jobId,
            ...analysisOutput,
            rawStructured: analysisOutput as object,
          },
        });

        return { jobId, analysis };
      });

      return NextResponse.json(
        {
          ...saved,
          provider: "deterministic",
          isFallback: true,
          notice:
            "Extracted using deterministic keyword matching because no live AI provider was available.",
        },
        { status: 201 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to analyze job description." },
      { status: 500 }
    );
  }
}
