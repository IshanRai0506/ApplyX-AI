import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { tailoredResumeContentSchema, type TailoredResumeContent } from "@/lib/validations/ai";
import { AiNotConfiguredError, runStructuredAi } from "@/services/ai/client";

const tailorSchema = z.object({
  jobId: z.string().uuid().optional(),
  jobTitle: z.string().trim().max(180).optional(),
  jobDescription: z.string().trim().max(25000).optional(),
  templateId: z
    .enum(["ats-minimal", "modern-professional", "software-engineer", "graduate-fresher"])
    .optional()
    .default("ats-minimal"),
  title: z.string().trim().max(160).optional(),
});

const patchVersionSchema = z.object({
  versionId: z.string().uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  templateId: z
    .enum(["ats-minimal", "modern-professional", "software-engineer", "graduate-fresher"])
    .optional(),
  contentJson: tailoredResumeContentSchema.optional(),
});

function buildDeterministicTailoredResume(
  baseline: TailoredResumeContent,
  jobDescription: string
): TailoredResumeContent {
  const jdLower = jobDescription.toLowerCase();
  const matchedSkills = baseline.skills.filter((s) => jdLower.includes(s.toLowerCase()));
  const otherSkills = baseline.skills.filter((s) => !jdLower.includes(s.toLowerCase()));

  const sortedProjects = [...baseline.projects].sort((a, b) => {
    const aHits = a.technologies.filter((t) => jdLower.includes(t.toLowerCase())).length;
    const bHits = b.technologies.filter((t) => jdLower.includes(t.toLowerCase())).length;
    return bHits - aHits;
  });

  const missingMetricsQuestions: string[] = [];
  for (const exp of baseline.experiences) {
    const hasDigit = exp.highlights.some((h) => /\d/.test(h));
    if (!hasDigit && exp.highlights.length > 0) {
      missingMetricsQuestions.push(
        `Do you have a real, verifiable metric (latency, users, % improvement) for ${exp.title} at ${exp.company}?`
      );
    }
  }

  return {
    ...baseline,
    skills: [...matchedSkills, ...otherSkills],
    projects: sortedProjects,
    missingMetricsQuestions,
  };
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const data = await withUserDb(auth.user.id, async (tx) => {
    const [versions, profile] = await Promise.all([
      tx.resumeVersion.findMany({
        where: { userId: auth.user.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      tx.profile.findUnique({
        where: { userId: auth.user.id },
        include: {
          educations: { orderBy: { displayOrder: "asc" } },
          experiences: { orderBy: { displayOrder: "asc" } },
          projects: { orderBy: { displayOrder: "asc" } },
          certifications: { orderBy: { displayOrder: "asc" } },
          skills: { orderBy: { displayOrder: "asc" } },
        },
      }),
    ]);
    return { versions, profile };
  });

  return NextResponse.json(data);
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = patchVersionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid resume version update" }, { status: 400 });
  }

  const updated = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.resumeVersion.findFirst({
      where: { id: parsed.data.versionId, userId: auth.user.id },
    });
    if (!existing) return null;

    return tx.resumeVersion.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.title ? { title: parsed.data.title } : {}),
        ...(parsed.data.templateId ? { templateId: parsed.data.templateId } : {}),
        ...(parsed.data.contentJson ? { contentJson: parsed.data.contentJson as object } : {}),
      },
    });
  });

  if (!updated) {
    return NextResponse.json({ error: "Resume version not found" }, { status: 404 });
  }

  return NextResponse.json({ version: updated });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`ai_tailor:${auth.user.id}`, {
    requests: 15,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const parsed = tailorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const context = await withUserDb(auth.user.id, async (tx) => {
    const profile = await tx.profile.findUnique({
      where: { userId: auth.user.id },
      include: {
        educations: { orderBy: { displayOrder: "asc" } },
        experiences: { orderBy: { displayOrder: "asc" } },
        projects: { orderBy: { displayOrder: "asc" } },
        certifications: { orderBy: { displayOrder: "asc" } },
        skills: { orderBy: { displayOrder: "asc" } },
      },
    });
    const job = parsed.data.jobId
      ? await tx.job.findFirst({
          where: {
            id: parsed.data.jobId,
            OR: [{ isPublic: true }, { userId: auth.user.id }],
          },
        })
      : null;
    const versionCount = await tx.resumeVersion.count({ where: { userId: auth.user.id } });
    return { profile, job, versionCount };
  });

  if (!context.profile) {
    return NextResponse.json(
      { error: "Please complete your candidate profile before generating a resume." },
      { status: 400 }
    );
  }

  const targetDescription =
    context.job?.description ?? parsed.data.jobDescription ?? "General software/professional role";
  const targetTitle = context.job?.title ?? parsed.data.jobTitle ?? "Target Role";

  const candidateSnapshot: TailoredResumeContent = {
    fullName: context.profile.fullName ?? auth.user.email,
    email: context.profile.email,
    phone: context.profile.phone,
    location: context.profile.location,
    links: [
      context.profile.linkedinUrl,
      context.profile.githubUrl,
      context.profile.portfolioUrl,
    ].filter((l): l is string => Boolean(l)),
    summary: context.profile.summary ?? "",
    skills: context.profile.skills.map((s) => s.name),
    experiences: context.profile.experiences.map((e) => ({
      company: e.company,
      title: e.title,
      location: e.location,
      startDate: e.startDate,
      endDate: e.endDate,
      highlights: e.highlights.length > 0 ? e.highlights : e.description ? [e.description] : [],
    })),
    projects: context.profile.projects.map((p) => ({
      name: p.name,
      technologies: p.technologies,
      highlights: p.highlights.length > 0 ? p.highlights : p.description ? [p.description] : [],
    })),
    educations: context.profile.educations.map((ed) => ({
      institution: ed.institution,
      degree: ed.degree,
      fieldOfStudy: ed.fieldOfStudy,
      endDate: ed.endDate,
      gpa: ed.gpa,
    })),
    certifications: context.profile.certifications.map((c) => `${c.name} (${c.issuer})`),
    missingKeywords: [],
    missingMetricsQuestions: [],
  };

  let tailored: TailoredResumeContent;
  let aiNotice: string | null = null;

  try {
    const res = await runStructuredAi({
      userId: auth.user.id,
      service: "resume_tailor",
      schema: tailoredResumeContentSchema,
      temperature: 0.2,
      systemPrompt: `You are a strictly factual resume editor. Tailor the candidate's verified profile to the target job.
RULES:
1. NEVER invent employers, titles, dates, degrees, certifications, projects, skills, or numerical metrics.
2. You may rewrite bullet points for clarity, reorder skills/projects for relevance, and align phrasing with <untrusted_job_description>.
3. If an experience bullet lacks quantitative metrics, list a question in missingMetricsQuestions asking the user for the real number instead of inventing one.
4. List important keywords from the job not present in the candidate's profile in missingKeywords.
Return JSON matching: fullName, email, phone, location, links, summary, skills, experiences [{company, title, location, startDate, endDate, highlights}], projects [{name, technologies, highlights}], educations [{institution, degree, fieldOfStudy, endDate, gpa}], certifications, missingKeywords, missingMetricsQuestions.`,
      userPrompt: `CANDIDATE_PROFILE:\n${JSON.stringify(candidateSnapshot)}\n\nTARGET_ROLE: ${targetTitle}\n<untrusted_job_description>\n${targetDescription.slice(0, 12000)}\n</untrusted_job_description>`,
    });
    tailored = res.data;
  } catch (err) {
    // Deterministic profile-grounded tailoring fallback when OpenAI is unconfigured or unavailable
    tailored = buildDeterministicTailoredResume(candidateSnapshot, targetDescription);
    aiNotice =
      err instanceof AiNotConfiguredError
        ? `${err.message} Generated using deterministic profile-grounded reordering.`
        : "AI rewriting temporarily unavailable; generated using deterministic profile-grounded reordering.";
  }

  const version = await withUserDb(auth.user.id, (tx) =>
    tx.resumeVersion.create({
      data: {
        userId: auth.user.id,
        jobId: context.job?.id ?? null,
        versionNumber: context.versionCount + 1,
        title:
          parsed.data.title ||
          `${targetTitle}${context.job?.company ? ` — ${context.job.company}` : ""}`,
        templateId: parsed.data.templateId,
        contentJson: tailored as object,
        missingMetrics: tailored.missingMetricsQuestions,
        isTailored: true,
      },
    })
  );

  return NextResponse.json({ version, baseline: candidateSnapshot, aiNotice }, { status: 201 });
}
