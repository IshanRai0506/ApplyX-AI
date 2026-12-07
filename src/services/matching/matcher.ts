export interface CandidatePreferencesInput {
  discoveryScope?: string | null;
  preferredTitles?: string[];
  countries?: string[];
  preferredWorkModes?: string[];
  preferredEmployment?: string[];
  targetSalaryMin?: number | null;
  preferredCompanies?: string[];
  excludedCompanies?: string[];
  excludedKeywords?: string[];
}

export interface CandidateMatchProfile {
  skills: Array<{ name: string; category: string }>;
  educations: Array<{ institution: string; degree: string; fieldOfStudy?: string | null }>;
  experiences: Array<{
    company: string;
    title: string;
    description?: string | null;
    highlights: string[];
  }>;
  projects: Array<{
    name: string;
    description?: string | null;
    technologies: string[];
    highlights: string[];
  }>;
  summary?: string | null;
  preferences?: CandidatePreferencesInput | null;
}

export interface JobMatchTarget {
  title: string;
  company?: string;
  country?: string | null;
  workMode?: string | null;
  employmentType?: string | null;
  salaryMax?: number | null;
  description: string;
  skills: string[];
  experienceLevel?: string | null;
  technicalSkills?: string[];
  softSkills?: string[];
  requiredQualifications?: string[];
  keywords?: string[];
  educationRequirements?: string | null;
}

export interface MatchBreakdown {
  overallScore: number;
  technicalSkillScore: number;
  educationScore: number;
  experienceScore: number;
  projectScore: number;
  keywordScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  relevantProjects: string[];
  relevantExperiences: string[];
  gaps: string[];
  learningAreas: string[];
  eligibilityConcerns: string[];
  whyMatches: string[];
  whyMayNotQualify: string[];
  suggestedImprovements: string[];
  explanation: string;
  weightsUsed: {
    technicalSkills: number;
    experience: number;
    education: number;
    projects: number;
    keywords: number;
  };
}

export const MATCH_WEIGHTS = {
  technicalSkills: 0.4,
  experience: 0.25,
  education: 0.15,
  projects: 0.1,
  keywords: 0.1,
} as const;

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").trim();
}

function tokenMatchesText(token: string, haystack: string): boolean {
  const normToken = normalizeToken(token);
  if (!normToken) return false;
  return haystack.includes(normToken);
}

export function calculateJobMatch(
  candidate: CandidateMatchProfile,
  job: JobMatchTarget
): MatchBreakdown {
  const candidateSkillNames = candidate.skills.map((s) => normalizeToken(s.name));
  const candidateCorpus = normalizeToken(
    [
      candidate.summary ?? "",
      ...candidate.skills.map((s) => s.name),
      ...candidate.experiences.flatMap((e) => [e.title, e.company, e.description ?? "", ...e.highlights]),
      ...candidate.projects.flatMap((p) => [p.name, p.description ?? "", ...p.technologies, ...p.highlights]),
      ...candidate.educations.map((ed) => `${ed.degree} ${ed.fieldOfStudy ?? ""} ${ed.institution}`),
    ].join(" ")
  );

  // 1. Technical Skills Score (40%)
  const targetSkills = Array.from(
    new Set([...(job.technicalSkills ?? []), ...job.skills].map((s) => s.trim()).filter(Boolean))
  );

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const skill of targetSkills) {
    const norm = normalizeToken(skill);
    const hasSkill =
      candidateSkillNames.some((cs) => cs === norm || cs.includes(norm) || norm.includes(cs)) ||
      tokenMatchesText(skill, candidateCorpus);
    if (hasSkill) {
      matchedSkills.push(skill);
    } else {
      missingSkills.push(skill);
    }
  }

  const technicalSkillScore =
    targetSkills.length > 0
      ? Math.round((matchedSkills.length / targetSkills.length) * 100)
      : candidate.skills.length > 0
      ? 75
      : 30;

  // 2. Experience Score (25%)
  const jobTitleTokens = normalizeToken(job.title)
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const relevantExperiences: string[] = [];
  for (const exp of candidate.experiences) {
    const expText = normalizeToken(`${exp.title} ${exp.description ?? ""} ${exp.highlights.join(" ")}`);
    const overlap = jobTitleTokens.filter((t) => expText.includes(t)).length;
    const skillOverlap = matchedSkills.filter((sk) => tokenMatchesText(sk, expText)).length;
    if (overlap > 0 || skillOverlap > 0) {
      relevantExperiences.push(`${exp.title} at ${exp.company}`);
    }
  }

  let experienceScore = 25;
  if (candidate.experiences.length === 0) {
    experienceScore = job.experienceLevel === "INTERN" || job.experienceLevel === "ENTRY" ? 55 : 20;
  } else {
    const base = Math.min(60, candidate.experiences.length * 25);
    const relevanceBonus = relevantExperiences.length > 0 ? 40 : 15;
    experienceScore = Math.min(100, base + relevanceBonus);
  }

  // 3. Education Score (15%)
  let educationScore = 40;
  if (candidate.educations.length > 0) {
    educationScore = 80;
    const eduReq = normalizeToken(job.educationRequirements ?? "");
    const eduCorpus = normalizeToken(
      candidate.educations.map((e) => `${e.degree} ${e.fieldOfStudy ?? ""}`).join(" ")
    );
    if (!eduReq || eduReq.split(/\s+/).some((tok) => tok.length > 3 && eduCorpus.includes(tok))) {
      educationScore = 95;
    }
  }

  // 4. Project Relevance Score (10%)
  const relevantProjects: string[] = [];
  for (const proj of candidate.projects) {
    const projText = normalizeToken(
      `${proj.name} ${proj.description ?? ""} ${proj.technologies.join(" ")} ${proj.highlights.join(" ")}`
    );
    const skillHits = targetSkills.filter((sk) => tokenMatchesText(sk, projText)).length;
    if (skillHits > 0) {
      relevantProjects.push(proj.name);
    }
  }
  const projectScore =
    candidate.projects.length === 0
      ? 30
      : Math.min(100, 40 + relevantProjects.length * 30);

  // 5. Keyword Coverage Score (10%)
  const targetKeywords = Array.from(
    new Set(
      [...(job.keywords ?? []), ...(job.softSkills ?? [])].map((k) => k.trim()).filter(Boolean)
    )
  );
  let keywordHits = 0;
  for (const kw of targetKeywords) {
    if (tokenMatchesText(kw, candidateCorpus)) {
      keywordHits++;
    }
  }
  const keywordScore =
    targetKeywords.length > 0
      ? Math.round((keywordHits / targetKeywords.length) * 100)
      : Math.min(100, technicalSkillScore);

  const overallScore = Math.round(
    technicalSkillScore * MATCH_WEIGHTS.technicalSkills +
      experienceScore * MATCH_WEIGHTS.experience +
      educationScore * MATCH_WEIGHTS.education +
      projectScore * MATCH_WEIGHTS.projects +
      keywordScore * MATCH_WEIGHTS.keywords
  );

  const gaps: string[] = [];
  if (missingSkills.length > 0) {
    gaps.push(`Missing listed skills: ${missingSkills.slice(0, 6).join(", ")}`);
  }
  if (candidate.experiences.length === 0 && job.experienceLevel !== "INTERN") {
    gaps.push("No prior work experience entries added to your verified profile.");
  }
  if (candidate.educations.length === 0) {
    gaps.push("No education credentials listed on your profile.");
  }

  const learningAreas = missingSkills.slice(0, 5).map(
    (sk) => `Build hands-on familiarity or a documented project demonstrating ${sk}`
  );

  const eligibilityConcerns: string[] = [];
  const whyMatches: string[] = [];
  const whyMayNotQualify: string[] = [];
  const suggestedImprovements: string[] = [...learningAreas];

  if (matchedSkills.length > 0) {
    whyMatches.push(`Matches ${matchedSkills.length} listed skill(s): ${matchedSkills.slice(0, 5).join(", ")}`);
  }
  if (relevantExperiences.length > 0) {
    whyMatches.push(`Relevant experience: ${relevantExperiences.slice(0, 2).join("; ")}`);
  }
  if (relevantProjects.length > 0) {
    whyMatches.push(`Relevant project(s): ${relevantProjects.slice(0, 2).join(", ")}`);
  }

  const prefs = candidate.preferences;
  if (prefs) {
    if (
      job.company &&
      prefs.excludedCompanies?.some((c) => c.toLowerCase() === job.company!.toLowerCase())
    ) {
      eligibilityConcerns.push("Company is in your excluded companies list.");
    }
    if (
      prefs.preferredWorkModes &&
      prefs.preferredWorkModes.length > 0 &&
      job.workMode &&
      !prefs.preferredWorkModes.includes(job.workMode)
    ) {
      eligibilityConcerns.push(`Work mode (${job.workMode}) differs from your preference.`);
    }
    if (
      prefs.preferredEmployment &&
      prefs.preferredEmployment.length > 0 &&
      job.employmentType &&
      !prefs.preferredEmployment.includes(job.employmentType)
    ) {
      eligibilityConcerns.push(`Employment type (${job.employmentType}) differs from your preference.`);
    }
    if (prefs.targetSalaryMin && job.salaryMax && job.salaryMax < prefs.targetSalaryMin) {
      eligibilityConcerns.push("Listed maximum salary is below your minimum target.");
    }
    const jobCorpus = `${job.title} ${job.description}`.toLowerCase();
    const hitExcludedKw = prefs.excludedKeywords?.filter((kw) =>
      jobCorpus.includes(kw.toLowerCase())
    );
    if (hitExcludedKw && hitExcludedKw.length > 0) {
      eligibilityConcerns.push(`Contains excluded keyword(s): ${hitExcludedKw.join(", ")}`);
    }
    if (
      job.company &&
      prefs.preferredCompanies?.some((c) => c.toLowerCase() === job.company!.toLowerCase())
    ) {
      whyMatches.push(`Company (${job.company}) is in your preferred companies list.`);
    }
  }

  if (missingSkills.length > 0) {
    whyMayNotQualify.push(`Missing skills: ${missingSkills.slice(0, 5).join(", ")}`);
  }
  if (candidate.experiences.length === 0 && job.experienceLevel === "SENIOR") {
    whyMayNotQualify.push("Role targets Senior level while your profile has no work experience listed.");
    suggestedImprovements.push("Target Entry/Graduate/Intern roles or add verified experience.");
  }

  const explanation = `Calculated transparently from your verified profile: ${matchedSkills.length}/${
    targetSkills.length || 1
  } target skills matched (${technicalSkillScore}%), ${relevantExperiences.length} relevant experience(s), and ${relevantProjects.length} relevant project(s). This is an internal ApplyX AI readiness indicator, not an employer ATS score.`;

  return {
    overallScore: Math.max(0, Math.min(100, overallScore)),
    technicalSkillScore,
    educationScore,
    experienceScore,
    projectScore,
    keywordScore,
    matchedSkills,
    missingSkills,
    relevantProjects,
    relevantExperiences,
    gaps,
    learningAreas,
    eligibilityConcerns,
    whyMatches,
    whyMayNotQualify,
    suggestedImprovements,
    explanation,
    weightsUsed: { ...MATCH_WEIGHTS },
  };
}
