export interface CandidateResumeSummary {
  id: string;
  title: string;
  fileName: string | null;
  isMaster: boolean;
  isVerified: boolean;
  extractedText: string | null;
}

export interface RecommendedResumeOption {
  id: string;
  title: string;
  fileName: string | null;
  isMaster: boolean;
  isVerified: boolean;
  score: number;
  reason: string;
}

export interface ResumeRecommendationResult {
  recommendedResumeId: string | null;
  reason: string;
  options: RecommendedResumeOption[];
}

export function recommendBestResume(
  resumes: CandidateResumeSummary[],
  jobSkills: string[],
  jobTitle: string,
  jobDescription: string
): ResumeRecommendationResult {
  if (resumes.length === 0) {
    return {
      recommendedResumeId: null,
      reason: "No uploaded resumes found; using your verified Master Profile.",
      options: [],
    };
  }

  const normalizedJobSkills = jobSkills.map((s) => s.toLowerCase()).filter(Boolean);
  const titleTokens = jobTitle
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const jdLower = jobDescription.toLowerCase();

  const scored: RecommendedResumeOption[] = resumes.map((r) => {
    const textLower = `${r.title} ${r.extractedText ?? ""}`.toLowerCase();
    const matchedSkills = normalizedJobSkills.filter((skill) => textLower.includes(skill));
    const matchedTitleTokens = titleTokens.filter((tok) => textLower.includes(tok));

    let score = matchedSkills.length * 10 + matchedTitleTokens.length * 6;
    if (r.isMaster) score += 12;
    if (r.isVerified) score += 10;
    if (r.extractedText && jdLower.length > 0 && matchedSkills.length === 0) {
      // Light fallback overlap on common role words
      if (titleTokens.some((tok) => r.title.toLowerCase().includes(tok))) {
        score += 8;
      }
    }

    const reasons: string[] = [];
    if (matchedSkills.length > 0) {
      reasons.push(`matches ${matchedSkills.length} job skill(s)`);
    }
    if (matchedTitleTokens.length > 0) {
      reasons.push("aligns with target role title");
    }
    if (r.isMaster) {
      reasons.push("marked as your Default resume");
    }
    if (r.isVerified) {
      reasons.push("verified profile data");
    }

    return {
      id: r.id,
      title: r.title,
      fileName: r.fileName,
      isMaster: r.isMaster,
      isVerified: r.isVerified,
      score,
      reason: reasons.length > 0 ? reasons.join(", ") : "Available in your resume library",
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0]!;

  return {
    recommendedResumeId: best.id,
    reason: `Recommended "${best.title}" (${best.reason}).`,
    options: scored,
  };
}
