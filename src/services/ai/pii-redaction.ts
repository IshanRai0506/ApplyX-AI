/**
 * Redacts unnecessary personal identifiable information (PII) before sending
 * candidate profile or resume text to external AI providers.
 */

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
// Matches international/US phone formats (at least 7 digits) while avoiding version numbers/years
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

export function redactTextPii(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(PHONE_PATTERN, "[REDACTED_PHONE]");
}

export interface RedactedProfileForAi {
  candidateLabel: "[CANDIDATE]";
  summary: string;
  skills: string[];
  experiences: Array<{
    title: string;
    company: string;
    startDate?: string | null;
    endDate?: string | null;
    highlights: string[];
  }>;
  projects: Array<{
    name: string;
    technologies: string[];
    highlights: string[];
  }>;
  educations: Array<{
    degree: string;
    institution: string;
    fieldOfStudy?: string | null;
    endDate?: string | null;
  }>;
  certifications?: string[];
}

export function redactCandidateProfileForAi(profile: {
  summary?: string | null;
  skills?: Array<{ name: string } | string>;
  experiences?: Array<{
    title: string;
    company: string;
    startDate?: string | null;
    endDate?: string | null;
    highlights?: string[];
    description?: string | null;
  }>;
  projects?: Array<{
    name: string;
    technologies?: string[];
    highlights?: string[];
    description?: string | null;
  }>;
  educations?: Array<{
    degree: string;
    institution: string;
    fieldOfStudy?: string | null;
    endDate?: string | null;
  }>;
  certifications?: Array<{ name: string; issuer: string } | string>;
}): RedactedProfileForAi {
  return {
    candidateLabel: "[CANDIDATE]",
    summary: redactTextPii(profile.summary),
    skills: (profile.skills ?? []).map((s) => (typeof s === "string" ? s : s.name)),
    experiences: (profile.experiences ?? []).map((exp) => ({
      title: exp.title,
      company: exp.company,
      startDate: exp.startDate ?? null,
      endDate: exp.endDate ?? null,
      highlights: (
        exp.highlights && exp.highlights.length > 0
          ? exp.highlights
          : exp.description
          ? [exp.description]
          : []
      ).map((h) => redactTextPii(h)),
    })),
    projects: (profile.projects ?? []).map((proj) => ({
      name: proj.name,
      technologies: proj.technologies ?? [],
      highlights: (
        proj.highlights && proj.highlights.length > 0
          ? proj.highlights
          : proj.description
          ? [proj.description]
          : []
      ).map((h) => redactTextPii(h)),
    })),
    educations: (profile.educations ?? []).map((ed) => ({
      degree: ed.degree,
      institution: ed.institution,
      fieldOfStudy: ed.fieldOfStudy ?? null,
      endDate: ed.endDate ?? null,
    })),
    ...(profile.certifications
      ? {
          certifications: profile.certifications.map((c) =>
            typeof c === "string" ? c : `${c.name} (${c.issuer})`
          ),
        }
      : {}),
  };
}
