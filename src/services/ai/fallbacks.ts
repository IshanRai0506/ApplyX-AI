import { z } from "zod";
import {
  applicationAnswerOutputSchema,
  coverLetterOutputSchema,
  interviewFeedbackOutputSchema,
  interviewQuestionsOutputSchema,
  jobAnalysisSchema,
} from "@/lib/validations/ai";

export interface FallbackProfileInput {
  fullName?: string | null;
  summary?: string | null;
  skills: Array<{ name: string }>;
  experiences: Array<{ title: string; company: string; highlights?: string[] }>;
  projects: Array<{ name: string; technologies?: string[]; highlights?: string[] }>;
  educations?: Array<{ degree: string; institution: string }>;
}

const KNOWN_SKILLS_CATALOG = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "Go",
  "Rust",
  "C++",
  "C#",
  "SQL",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "Redis",
  "React",
  "Next.js",
  "Vue",
  "Angular",
  "Node.js",
  "Express",
  "Django",
  "FastAPI",
  "Spring Boot",
  "GraphQL",
  "REST",
  "Docker",
  "Kubernetes",
  "AWS",
  "GCP",
  "Azure",
  "Terraform",
  "CI/CD",
  "Git",
  "Linux",
  "Tailwind CSS",
  "Prisma",
  "Playwright",
  "Vitest",
  "Jest",
  "Machine Learning",
  "LLM",
  "OpenAI",
  "Data Analysis",
  "Figma",
  "Product Management",
  "Agile",
];

export function buildDeterministicApplicationAnswer(params: {
  question: string;
  existingAnswer?: string;
  tone: "PROFESSIONAL" | "CONCISE" | "DETAILED" | "CONFIDENT";
  action: "GENERATE" | "SHORTEN" | "EXPAND";
  profile: FallbackProfileInput;
  job?: { title: string; company: string } | null;
}): z.infer<typeof applicationAnswerOutputSchema> {
  const groundedFactsUsed: string[] = [];
  const topSkills = params.profile.skills.slice(0, 6).map((s) => s.name);
  const latestExp = params.profile.experiences[0];
  const topProject = params.profile.projects[0];

  if (topSkills.length > 0) {
    groundedFactsUsed.push(`Skills: ${topSkills.join(", ")}`);
  }
  if (latestExp) {
    groundedFactsUsed.push(`Experience: ${latestExp.title} at ${latestExp.company}`);
  }
  if (topProject) {
    groundedFactsUsed.push(`Project: ${topProject.name}`);
  }
  if (params.profile.summary) {
    groundedFactsUsed.push("Profile summary");
  }

  if (params.action === "SHORTEN" && params.existingAnswer?.trim()) {
    const sentences = params.existingAnswer
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    const shortened = sentences.slice(0, 2).join(" ");
    return {
      answer: shortened || params.existingAnswer.trim().slice(0, 280),
      groundedFactsUsed,
    };
  }

  const targetRole = params.job
    ? `${params.job.title} at ${params.job.company}`
    : "this position";

  const parts: string[] = [];
  if (params.action === "EXPAND" && params.existingAnswer?.trim()) {
    parts.push(params.existingAnswer.trim());
  } else if (params.profile.summary?.trim()) {
    parts.push(params.profile.summary.trim());
  } else {
    parts.push(
      `In approaching ${targetRole}, I bring hands-on experience aligned with the core requirements.`
    );
  }

  if (latestExp) {
    const highlight = latestExp.highlights?.[0];
    parts.push(
      highlight
        ? `Most recently as ${latestExp.title} at ${latestExp.company}, I worked on ${highlight.replace(/\.$/, "")}.`
        : `Most recently, I served as ${latestExp.title} at ${latestExp.company}.`
    );
  }

  if (params.tone !== "CONCISE" && topProject) {
    const tech =
      topProject.technologies && topProject.technologies.length > 0
        ? ` using ${topProject.technologies.slice(0, 4).join(", ")}`
        : "";
    parts.push(`I also built ${topProject.name}${tech}.`);
  }

  if (topSkills.length > 0) {
    parts.push(`My relevant technical skills include ${topSkills.join(", ")}.`);
  }

  return {
    answer: parts.join(" "),
    groundedFactsUsed,
  };
}

export function buildDeterministicCoverLetter(params: {
  profile: FallbackProfileInput;
  company: string;
  roleTitle: string;
  userInstructions?: string;
  tone: "PROFESSIONAL" | "ENTHUSIASTIC" | "CONCISE" | "TECHNICAL";
}): z.infer<typeof coverLetterOutputSchema> {
  const candidateName = params.profile.fullName?.trim() || "Candidate";
  const topSkills = params.profile.skills.slice(0, 8).map((s) => s.name);
  const latestExp = params.profile.experiences[0];
  const topProject = params.profile.projects[0];
  const education = params.profile.educations?.[0];

  const paragraphs: string[] = [
    `Dear ${params.company} Hiring Team,`,
    `I am writing to express my interest in the ${params.roleTitle} position at ${params.company}.${
      params.profile.summary?.trim() ? ` ${params.profile.summary.trim()}` : ""
    }`,
  ];

  if (latestExp) {
    const highlightText =
      latestExp.highlights && latestExp.highlights.length > 0
        ? ` Key work included ${latestExp.highlights.slice(0, 2).join(" and ")}.`
        : "";
    paragraphs.push(
      `In my role as ${latestExp.title} at ${latestExp.company}, I contributed directly to delivery and execution.${highlightText}`
    );
  }

  if (topProject && params.tone !== "CONCISE") {
    const techList =
      topProject.technologies && topProject.technologies.length > 0
        ? ` utilizing ${topProject.technologies.slice(0, 5).join(", ")}`
        : "";
    paragraphs.push(
      `Additionally, through ${topProject.name}${techList}, I applied practical problem-solving to build reliable solutions.`
    );
  }

  if (topSkills.length > 0 || education) {
    const skillClause =
      topSkills.length > 0 ? `Core skills from my background include ${topSkills.join(", ")}.` : "";
    const eduClause = education
      ? ` I hold ${education.degree} from ${education.institution}.`
      : "";
    paragraphs.push(`${skillClause}${eduClause}`.trim());
  }

  paragraphs.push(
    `Thank you for your time and consideration. I welcome the opportunity to discuss how my background aligns with the ${params.roleTitle} team at ${params.company}.`,
    `Sincerely,\n${candidateName}`
  );

  return {
    subject: `Application for ${params.roleTitle} — ${candidateName}`,
    content: paragraphs.join("\n\n"),
  };
}

export function buildDeterministicInterviewQuestions(params: {
  roleTitle: string;
  company?: string | null;
  interviewType: "TECHNICAL" | "BEHAVIORAL" | "HR" | "PROJECT_DEEP_DIVE" | "MIXED";
  profile?: FallbackProfileInput | null;
}): z.infer<typeof interviewQuestionsOutputSchema> {
  const companyLabel = params.company?.trim() || "the company";
  const topSkill = params.profile?.skills[0]?.name || "your primary technical stack";
  const topProject = params.profile?.projects[0]?.name || "a recent project";
  const latestExp = params.profile?.experiences[0];

  const questions: z.infer<typeof interviewQuestionsOutputSchema>["questions"] = [
    {
      category: "ROLE_SPECIFIC",
      question: `What interests you about the ${params.roleTitle} role at ${companyLabel}, and how does your background align with it?`,
      framework: "Present → Past → Future",
      sampleAnswer: latestExp
        ? `Connect your work as ${latestExp.title} at ${latestExp.company} and your skills in ${topSkill} to the responsibilities of ${params.roleTitle}.`
        : `Connect your core skills in ${topSkill} and recent hands-on work to the responsibilities of ${params.roleTitle}.`,
    },
    {
      category: "TECHNICAL",
      question: `Walk through a challenging technical problem you solved using ${topSkill}. How did you evaluate tradeoffs?`,
      framework: "Context → Options Evaluated → Decision → Outcome",
      sampleAnswer: `Explain the concrete constraints you faced, why you chose your approach with ${topSkill}, and what you learned.`,
    },
    {
      category: "PROJECT",
      question: `Tell me about ${topProject}. What was your specific ownership, architecture decision, and biggest lesson learned?`,
      framework: "STAR (Situation, Task, Action, Result)",
      sampleAnswer: `Focus strictly on your individual contributions on ${topProject}, key technical choices, and verifiable outcomes.`,
    },
    {
      category: "BEHAVIORAL",
      question: `Describe a time you received critical feedback or disagreed with a teammate on an implementation. How did you resolve it?`,
      framework: "STAR (Situation, Task, Action, Result)",
      sampleAnswer: `Share a real example emphasizing active listening, objective criteria, and constructive alignment.`,
    },
    {
      category: "TECHNICAL",
      question: `How do you ensure code quality, reliability, and maintainability when shipping features under a deadline for a ${params.roleTitle} team?`,
      framework: "Testing → Code Review → Monitoring → Iteration",
      sampleAnswer: `Highlight your practical habits around automated testing, incremental PRs, error handling, and observability.`,
    },
    {
      category: "HR",
      question: `What kind of team environment and engineering culture helps you do your best work as a ${params.roleTitle}?`,
      framework: "Values → Collaboration Style → Growth Goals",
      sampleAnswer: `Describe your preferred collaboration cadence, feedback loop, and how you contribute to team momentum.`,
    },
  ];

  return { questions };
}

export function buildDeterministicInterviewFeedback(params: {
  question: string;
  framework?: string | null;
  userAnswer: string;
}): z.infer<typeof interviewFeedbackOutputSchema> {
  const words = params.userAnswer.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const lower = params.userAnswer.toLowerCase();

  const hasContext = /(situation|context|when i|while working|at my|in my)/i.test(lower);
  const hasAction = /(i built|i implemented|i led|i designed|i debugged|i created|i collaborated|i resolved)/i.test(lower);
  const hasOutcome = /(result|outcome|improved|reduced|increased|launched|shipped|learned)/i.test(lower);

  const strengths: string[] = [];
  const improvements: string[] = [];

  if (wordCount >= 40) {
    strengths.push(`Good response depth (${wordCount} words).`);
  } else {
    improvements.push(`Expand your answer beyond ${wordCount} words with concrete details.`);
  }

  if (hasContext) {
    strengths.push("Sets clear context for the example.");
  } else {
    improvements.push("Start with 1-2 sentences establishing the situation and your role.");
  }

  if (hasAction) {
    strengths.push("Uses clear first-person ownership verbs.");
  } else {
    improvements.push("Highlight your specific individual actions ('I designed', 'I implemented') rather than generalities.");
  }

  if (hasOutcome) {
    strengths.push("Connects actions to a concrete outcome or lesson.");
  } else {
    improvements.push("Close with the measurable or observable outcome and what you learned.");
  }

  let score = 4;
  if (wordCount >= 35) score += 1;
  if (wordCount >= 75) score += 1;
  if (hasContext) score += 1;
  if (hasAction) score += 2;
  if (hasOutcome) score += 1;
  score = Math.min(9, Math.max(3, score));

  return {
    score,
    strengths: strengths.length > 0 ? strengths : ["Directly addresses the prompt."],
    improvements:
      improvements.length > 0
        ? improvements
        : [`Review against ${params.framework || "STAR"} for conciseness.`],
    feedbackSummary: `Structured rubric review (score ${score}/10): ${
      hasAction && hasOutcome
        ? "Strong ownership and outcome framing."
        : "Solid start; tighten structure with explicit context, personal action, and outcome."
    }`,
  };
}

export function buildDeterministicJobAnalysis(params: {
  title?: string;
  company?: string;
  applicationUrl?: string | null;
  description: string;
}): z.infer<typeof jobAnalysisSchema> {
  const desc = params.description;
  const lowerDesc = desc.toLowerCase();

  const technicalSkills = KNOWN_SKILLS_CATALOG.filter((skill) => {
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(lowerDesc);
  });

  const expMatch = desc.match(/(\d+\+?\s*(?:-|to)?\s*\d*\s+years?\s+(?:of\s+)?experience[^.\n]*)/i);
  const eduMatch = desc.match(/(Bachelor(?:'s)?|Master(?:'s)?|Ph\.?D\.?|B\.S\.|M\.S\.)[^.\n]*/i);

  const bulletLines = desc
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*]+/, "").trim())
    .filter((line) => line.length >= 20 && line.length <= 220);

  const firstLine = desc.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "Target Role";

  const extractedLocation = /\bremote\b/i.test(desc)
    ? "Remote"
    : /\bhybrid\b/i.test(desc)
    ? "Hybrid"
    : null;

  const employmentType = /\bintern(?:ship)?\b/i.test(desc)
    ? "Internship"
    : /\bcontract\b/i.test(desc)
    ? "Contract"
    : /\bpart[- ]time\b/i.test(desc)
    ? "Part-time"
    : "Full-time";

  return {
    extractedTitle: params.title?.trim() || firstLine.slice(0, 120),
    extractedCompany: params.company?.trim() || "Unspecified Company",
    extractedLocation,
    employmentType,
    experienceRequirements: expMatch ? expMatch[0].trim() : null,
    educationRequirements: eduMatch ? eduMatch[0].trim() : null,
    technicalSkills,
    softSkills: ["Communication", "Collaboration", "Problem Solving"].filter((s) =>
      lowerDesc.includes(s.toLowerCase())
    ),
    requiredQualifications: bulletLines.slice(0, 5),
    preferredQualifications: bulletLines.slice(5, 8),
    responsibilities: bulletLines.slice(0, 6),
    keywords: technicalSkills.slice(0, 12),
    applicationUrl: params.applicationUrl ?? null,
  };
}
