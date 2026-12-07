export interface ReadinessCheckInput {
  fullName: string | null | undefined;
  email: string | null | undefined;
  phone: string | null | undefined;
  hasVerifiedResumeOrProfile: boolean;
  hasTailoredResume: boolean;
  hasCoverLetter: boolean;
  coverLetterRequired: boolean;
  applicationUrl: string | null | undefined;
  answeredQuestionsCount: number;
  requiredQuestionsCount: number;
}

export interface ReadinessCheckItem {
  key: string;
  label: string;
  passed: boolean;
  required: boolean;
  message: string;
}

export interface ReadinessReport {
  ready: boolean;
  score: number;
  missingRequired: string[];
  warnings: string[];
  checks: ReadinessCheckItem[];
}

export function evaluateApplicationReadiness(input: ReadinessCheckInput): ReadinessReport {
  const checks: ReadinessCheckItem[] = [
    {
      key: "personal_details",
      label: "Verified personal contact details",
      passed: Boolean(input.fullName && input.email),
      required: true,
      message:
        input.fullName && input.email
          ? "Full name and email are ready."
          : "Full name and email are required in your profile.",
    },
    {
      key: "verified_source",
      label: "Verified candidate profile or resume",
      passed: input.hasVerifiedResumeOrProfile,
      required: true,
      message: input.hasVerifiedResumeOrProfile
        ? "Verified candidate profile data available."
        : "Complete or verify at least one profile section or resume.",
    },
    {
      key: "tailored_resume",
      label: "Job-tailored resume prepared",
      passed: input.hasTailoredResume,
      required: true,
      message: input.hasTailoredResume
        ? "Tailored resume version generated."
        : "Tailored resume has not been generated yet.",
    },
    {
      key: "application_answers",
      label: "Application questions prepared",
      passed: input.answeredQuestionsCount >= input.requiredQuestionsCount,
      required: input.requiredQuestionsCount > 0,
      message: `${input.answeredQuestionsCount}/${input.requiredQuestionsCount} questions prepared.`,
    },
    {
      key: "cover_letter",
      label: "Cover letter prepared",
      passed: !input.coverLetterRequired || input.hasCoverLetter,
      required: input.coverLetterRequired,
      message: input.hasCoverLetter
        ? "Cover letter is ready."
        : input.coverLetterRequired
        ? "Cover letter is requested but not generated yet."
        : "Cover letter optional.",
    },
    {
      key: "application_url",
      label: "Official application URL",
      passed: Boolean(input.applicationUrl),
      required: false,
      message: input.applicationUrl
        ? "Official application link verified."
        : "No external application URL attached; you can still track this application manually.",
    },
    {
      key: "phone",
      label: "Phone number",
      passed: Boolean(input.phone),
      required: false,
      message: input.phone
        ? "Phone number ready for autofill."
        : "Phone number is optional, but many ATS forms ask for it.",
    },
  ];

  const missingRequired = checks
    .filter((c) => c.required && !c.passed)
    .map((c) => c.message);

  const warnings = checks
    .filter((c) => !c.required && !c.passed)
    .map((c) => c.message);

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);

  return {
    ready: missingRequired.length === 0,
    score,
    missingRequired,
    warnings,
    checks,
  };
}

export type AtsPlatform = "GREENHOUSE" | "LEVER" | "ASHBY" | "WORKABLE" | "SMARTRECRUITERS" | "EXTERNAL";

export function detectAtsPlatform(url: string | null | undefined): {
  platform: AtsPlatform;
  supportsDirectApiSubmission: boolean;
  autofillStrategy: string;
} {
  if (!url) {
    return {
      platform: "EXTERNAL",
      supportsDirectApiSubmission: false,
      autofillStrategy: "Manual pack & copy-ready fields",
    };
  }
  const lower = url.toLowerCase();
  if (lower.includes("greenhouse.io")) {
    return {
      platform: "GREENHOUSE",
      supportsDirectApiSubmission: false,
      autofillStrategy: "Copy-ready pack + ApplyX Chrome extension Greenhouse adapter",
    };
  }
  if (lower.includes("lever.co")) {
    return {
      platform: "LEVER",
      supportsDirectApiSubmission: false,
      autofillStrategy: "Copy-ready pack + ApplyX Chrome extension Lever adapter",
    };
  }
  if (lower.includes("ashbyhq.com")) {
    return {
      platform: "ASHBY",
      supportsDirectApiSubmission: false,
      autofillStrategy: "Copy-ready pack + ApplyX Chrome extension Ashby adapter",
    };
  }
  if (lower.includes("workable.com")) {
    return {
      platform: "WORKABLE",
      supportsDirectApiSubmission: false,
      autofillStrategy: "Copy-ready pack + ApplyX Chrome extension Workable adapter",
    };
  }
  if (lower.includes("smartrecruiters.com")) {
    return {
      platform: "SMARTRECRUITERS",
      supportsDirectApiSubmission: false,
      autofillStrategy: "Copy-ready pack + official SmartRecruiters portal link",
    };
  }
  return {
    platform: "EXTERNAL",
    supportsDirectApiSubmission: false,
    autofillStrategy: "Copy-ready pack + official external application link",
  };
}
