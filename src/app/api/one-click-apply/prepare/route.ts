import { NextResponse, type NextRequest } from "next/server";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { oneClickPrepareSchema } from "@/lib/validations/application";
import { calculateJobMatch } from "@/services/matching/matcher";
import { detectAtsPlatform, evaluateApplicationReadiness } from "@/services/applications/readiness";
import { recommendBestResume } from "@/services/applications/resume-recommender";
import {
  applicationAnswerOutputSchema,
  coverLetterOutputSchema,
  tailoredResumeContentSchema,
  type TailoredResumeContent,
} from "@/lib/validations/ai";
import { AiNotConfiguredError, runStructuredAi } from "@/services/ai/client";
import {
  buildDeterministicApplicationAnswer,
  buildDeterministicCoverLetter,
} from "@/services/ai/fallbacks";
import { redactCandidateProfileForAi, redactTextPii } from "@/services/ai/pii-redaction";

const DEFAULT_QUESTIONS = [
  "Why are you interested in this role and company?",
  "Tell us about a challenging project you worked on and your contribution.",
  "Why do you believe you are a strong fit for this position?",
];

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`one_click_prepare:${auth.user.id}`, {
    requests: 15,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded. Please wait briefly." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const parsed = oneClickPrepareSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid preparation request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { jobId, resumeId, includeCoverLetter, tailorResume, templateId, allowDuplicate } = parsed.data;
  const questionsToPrep = parsed.data.questions?.length ? parsed.data.questions : DEFAULT_QUESTIONS;

  const context = await withUserDb(auth.user.id, async (tx) => {
    const [profile, job, existingApp, analysis, versionCount] = await Promise.all([
      tx.profile.findUnique({
        where: { userId: auth.user.id },
        include: {
          educations: { orderBy: { displayOrder: "asc" } },
          experiences: { orderBy: { displayOrder: "asc" } },
          projects: { orderBy: { displayOrder: "asc" } },
          certifications: { orderBy: { displayOrder: "asc" } },
          skills: { orderBy: { displayOrder: "asc" } },
          resumes: { orderBy: { createdAt: "desc" } },
        },
      }),
      tx.job.findFirst({
        where: {
          id: jobId,
          OR: [{ isPublic: true }, { userId: auth.user.id }],
        },
      }),
      tx.application.findFirst({
        where: { userId: auth.user.id, jobId },
      }),
      tx.jobAnalysis.findUnique({
        where: { userId_jobId: { userId: auth.user.id, jobId } },
      }),
      tx.resumeVersion.count({ where: { userId: auth.user.id } }),
    ]);

    return { profile, job, existingApp, analysis, versionCount };
  });

  if (!context.job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (context.existingApp && !allowDuplicate) {
    return NextResponse.json(
      {
        error: "You already have an application record for this job.",
        code: "DUPLICATE_APPLICATION",
        existingApplicationId: context.existingApp.id,
        existingStatus: context.existingApp.status,
      },
      { status: 409 }
    );
  }

  if (!context.profile) {
    return NextResponse.json(
      { error: "Please create your candidate profile first." },
      { status: 400 }
    );
  }

  const profile = context.profile;
  const job = context.job;

  // 1. Compute transparent compatibility match
  const match = calculateJobMatch(
    {
      summary: profile.summary,
      skills: profile.skills,
      educations: profile.educations,
      experiences: profile.experiences,
      projects: profile.projects,
    },
    {
      title: job.title,
      description: job.description,
      skills: job.skills,
      experienceLevel: job.experienceLevel,
      technicalSkills: context.analysis?.technicalSkills ?? [],
      softSkills: context.analysis?.softSkills ?? [],
      requiredQualifications: context.analysis?.requiredQualifications ?? [],
      keywords: context.analysis?.keywords ?? [],
      educationRequirements: context.analysis?.educationRequirements ?? null,
    }
  );

  // 2. Build factual baseline resume content from verified profile
  const baselineResume: TailoredResumeContent = {
    fullName: profile.fullName ?? auth.user.email,
    email: profile.email,
    phone: profile.phone,
    location: profile.location,
    links: [profile.linkedinUrl, profile.githubUrl, profile.portfolioUrl].filter(
      (l): l is string => Boolean(l)
    ),
    summary: profile.summary ?? "",
    skills: profile.skills.map((s) => s.name),
    experiences: profile.experiences.map((e) => ({
      company: e.company,
      title: e.title,
      location: e.location,
      startDate: e.startDate,
      endDate: e.endDate,
      highlights: e.highlights.length > 0 ? e.highlights : e.description ? [e.description] : [],
    })),
    projects: profile.projects.map((p) => ({
      name: p.name,
      technologies: p.technologies,
      highlights: p.highlights.length > 0 ? p.highlights : p.description ? [p.description] : [],
    })),
    educations: profile.educations.map((ed) => ({
      institution: ed.institution,
      degree: ed.degree,
      fieldOfStudy: ed.fieldOfStudy,
      endDate: ed.endDate,
      gpa: ed.gpa,
    })),
    certifications: profile.certifications.map((c) => `${c.name} (${c.issuer})`),
    missingKeywords: match.missingSkills,
    missingMetricsQuestions: [],
  };

  let finalResumeContent = baselineResume;
  let aiNotice: string | null = null;
  let providerUsed = "deterministic";
  let isFallback = false;

  const resumeRecommendation = recommendBestResume(
    profile.resumes.map((r) => ({
      id: r.id,
      title: r.title,
      fileName: r.fileName,
      isMaster: r.isMaster,
      isVerified: r.isVerified,
      extractedText: r.extractedText,
    })),
    job.skills,
    job.title,
    job.description
  );
  const selectedOriginalResume =
    profile.resumes.find((r) => r.id === resumeId) ??
    profile.resumes.find((r) => r.id === resumeRecommendation.recommendedResumeId) ??
    null;

  const aiConsentGranted = hasExternalAiConsent(request, undefined, auth.user);
  const redactedCandidate = {
    ...redactCandidateProfileForAi(profile),
    fullName: "[CANDIDATE]",
    email: "[REDACTED_EMAIL]",
    phone: "[REDACTED_PHONE]",
    location: profile.location ?? null,
    links: [],
  };

  if (!tailorResume) {
    isFallback = true;
    aiNotice = "Prepared using your verified profile without AI rewriting (tailoring skipped).";
  } else if (!aiConsentGranted) {
    isFallback = true;
    aiNotice =
      "External AI consent not granted. Prepared application pack locally using deterministic profile-grounded templates.";
  } else {
    // 3. Tailor resume with AI if configured
    try {
      const { data: tailored, provider } = await runStructuredAi({
        userId: auth.user.id,
        service: "one_click_tailor_resume",
        schema: tailoredResumeContentSchema,
        temperature: 0.2,
        systemPrompt: `Tailor the candidate's verified profile to the job description without inventing any facts, employers, dates, or metrics. Return JSON matching TailoredResumeContent.`,
        userPrompt: `CANDIDATE: ${JSON.stringify(redactedCandidate)}\nBASE_RESUME_EXCERPT: ${
          selectedOriginalResume?.extractedText
            ? redactTextPii(selectedOriginalResume.extractedText).slice(0, 3000)
            : "None"
        }\nJOB: ${job.title} at ${job.company}\n<untrusted_job_description>\n${redactTextPii(job.description).slice(0, 10000)}\n</untrusted_job_description>`,
      });
      finalResumeContent = {
        ...tailored,
        fullName: baselineResume.fullName,
        email: baselineResume.email,
        phone: baselineResume.phone,
        location: baselineResume.location,
        links: baselineResume.links,
      };
      providerUsed = provider;
    } catch (err) {
      isFallback = true;
      aiNotice =
        err instanceof AiNotConfiguredError
          ? `${err.message} Prepared application pack using deterministic local fallback.`
          : "AI tailoring unavailable; prepared application pack using deterministic local fallback.";
    }
  }

  // 4. Generate cover letter if requested
  let coverLetterText: string | null = null;
  if (includeCoverLetter) {
    if (!aiNotice && aiConsentGranted && tailorResume) {
      try {
        const { data: cl } = await runStructuredAi({
          userId: auth.user.id,
          service: "one_click_cover_letter",
          schema: coverLetterOutputSchema,
          temperature: 0.3,
          systemPrompt: `Write a factual, tailored cover letter strictly grounded in CANDIDATE. Never fabricate facts. Return JSON { subject?, content }.`,
          userPrompt: `CANDIDATE: ${JSON.stringify(redactedCandidate)}\nCOMPANY: ${job.company}\nROLE: ${job.title}\n<untrusted_job_description>\n${redactTextPii(job.description).slice(0, 8000)}\n</untrusted_job_description>`,
        });
        coverLetterText = cl.content;
      } catch {
        coverLetterText = buildDeterministicCoverLetter({
          profile,
          company: job.company,
          roleTitle: job.title,
          tone: "PROFESSIONAL",
        }).content;
      }
    } else {
      coverLetterText = buildDeterministicCoverLetter({
        profile,
        company: job.company,
        roleTitle: job.title,
        tone: "PROFESSIONAL",
      }).content;
    }
  }

  // 5. Prepare application answers
  const preparedAnswers: Array<{ question: string; answer: string; provenance: "AI_SUGGESTED" | "USER_PROVIDED" }> = [];
  for (const q of questionsToPrep) {
    if (!aiNotice && aiConsentGranted && tailorResume) {
      try {
        const { data: ans } = await runStructuredAi({
          userId: auth.user.id,
          service: "one_click_answer",
          schema: applicationAnswerOutputSchema,
          temperature: 0.25,
          systemPrompt: `Answer the application question truthfully using only CANDIDATE facts. Return JSON { answer, groundedFactsUsed }.`,
          userPrompt: `QUESTION: ${redactTextPii(q)}\nJOB: ${job.title} at ${job.company}\nCANDIDATE: ${JSON.stringify(redactedCandidate)}`,
        });
        preparedAnswers.push({ question: q, answer: ans.answer, provenance: "AI_SUGGESTED" });
        continue;
      } catch {
        // Fall through to deterministic answer
      }
    }
    const detAns = buildDeterministicApplicationAnswer({
      question: q,
      tone: "PROFESSIONAL",
      action: "GENERATE",
      profile,
      job: { title: job.title, company: job.company },
    });
    preparedAnswers.push({ question: q, answer: detAns.answer, provenance: "USER_PROVIDED" });
  }

  // 6. Evaluate readiness
  const hasVerifiedSource =
    profile.resumes.some((r) => r.isVerified) ||
    profile.experiences.length > 0 ||
    profile.projects.length > 0 ||
    profile.educations.length > 0;

  const readiness = evaluateApplicationReadiness({
    fullName: profile.fullName,
    email: profile.email,
    phone: profile.phone,
    hasVerifiedResumeOrProfile: hasVerifiedSource,
    hasTailoredResume: true,
    hasCoverLetter: Boolean(coverLetterText),
    coverLetterRequired: includeCoverLetter,
    applicationUrl: job.applicationUrl,
    answeredQuestionsCount: preparedAnswers.length,
    requiredQuestionsCount: aiNotice ? 0 : questionsToPrep.length,
  });

  const atsInfo = detectAtsPlatform(job.applicationUrl);
  const initialStatus = readiness.ready ? "READY_TO_APPLY" : "PREPARING";

  // 7. Persist pack atomically in user-scoped transaction
  const savedPack = await withUserDb(auth.user.id, async (tx) => {
    await tx.jobMatch.upsert({
      where: { userId_jobId: { userId: auth.user.id, jobId: job.id } },
      update: {
        overallScore: match.overallScore,
        technicalSkillScore: match.technicalSkillScore,
        educationScore: match.educationScore,
        experienceScore: match.experienceScore,
        projectScore: match.projectScore,
        keywordScore: match.keywordScore,
        matchedSkills: match.matchedSkills,
        missingSkills: match.missingSkills,
        relevantProjects: match.relevantProjects,
        relevantExperiences: match.relevantExperiences,
        gaps: match.gaps,
        learningAreas: match.learningAreas,
        explanation: match.explanation,
        weightsUsed: match.weightsUsed as object,
      },
      create: {
        userId: auth.user.id,
        jobId: job.id,
        overallScore: match.overallScore,
        technicalSkillScore: match.technicalSkillScore,
        educationScore: match.educationScore,
        experienceScore: match.experienceScore,
        projectScore: match.projectScore,
        keywordScore: match.keywordScore,
        matchedSkills: match.matchedSkills,
        missingSkills: match.missingSkills,
        relevantProjects: match.relevantProjects,
        relevantExperiences: match.relevantExperiences,
        gaps: match.gaps,
        learningAreas: match.learningAreas,
        explanation: match.explanation,
        weightsUsed: match.weightsUsed as object,
      },
    });

    const resumeVersion = await tx.resumeVersion.create({
      data: {
        userId: auth.user.id,
        jobId: job.id,
        versionNumber: context.versionCount + 1,
        title: `${job.title} — ${job.company}`,
        templateId,
        contentJson: finalResumeContent as object,
        missingMetrics: finalResumeContent.missingMetricsQuestions,
        isTailored: true,
      },
    });

    const coverLetter = coverLetterText
      ? await tx.coverLetter.create({
          data: {
            userId: auth.user.id,
            jobId: job.id,
            title: `${job.title} — ${job.company}`,
            company: job.company,
            roleTitle: job.title,
            content: coverLetterText,
          },
        })
      : null;

    const application = await tx.application.create({
      data: {
        userId: auth.user.id,
        jobId: job.id,
        company: job.company,
        jobTitle: job.title,
        applicationUrl: job.applicationUrl,
        status: initialStatus,
        method: "AUTOFILL_PACK",
        resumeVersionId: resumeVersion.id,
        coverLetterId: coverLetter?.id ?? null,
        readinessPassed: readiness.ready,
        readinessReport: readiness as object,
        userConfirmed: false,
      },
    });

    for (const ans of preparedAnswers) {
      await tx.applicationAnswer.create({
        data: {
          userId: auth.user.id,
          applicationId: application.id,
          jobId: job.id,
          question: ans.question,
          answer: ans.answer,
          provenance: ans.provenance,
          userApproved: false,
        },
      });
    }

    await tx.applicationEvent.create({
      data: {
        userId: auth.user.id,
        applicationId: application.id,
        toStatus: initialStatus,
        summary: "One-Click Apply application pack prepared for user review.",
      },
    });

    const answers = await tx.applicationAnswer.findMany({
      where: { applicationId: application.id, userId: auth.user.id },
    });

    return { application, resumeVersion, coverLetter, answers };
  });

  return NextResponse.json(
    {
      ...savedPack,
      match,
      readiness,
      atsInfo,
      provider: providerUsed,
      isFallback,
      aiNotice,
      recommendedResume: {
        id: selectedOriginalResume?.id ?? null,
        title: selectedOriginalResume?.title ?? "Verified Master Profile",
        reason: resumeRecommendation.reason,
      },
      availableResumes: resumeRecommendation.options,
      copyReadyDetails: {
        fullName: profile.fullName ?? "",
        email: profile.email,
        phone: profile.phone ?? "",
        location: profile.location ?? "",
        linkedinUrl: profile.linkedinUrl ?? "",
        githubUrl: profile.githubUrl ?? "",
        portfolioUrl: profile.portfolioUrl ?? "",
      },
    },
    { status: 201 }
  );
}
