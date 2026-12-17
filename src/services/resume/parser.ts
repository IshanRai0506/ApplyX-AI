import mammoth from "mammoth";
import { parsedResumeSchema, type ParsedResumeData } from "@/lib/validations/ai";
import { runStructuredAi } from "@/services/ai/client";
import { redactTextPii } from "@/services/ai/pii-redaction";

export const MAX_RESUME_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_RESUME_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export interface FileValidationResult {
  valid: boolean;
  fileType?: "pdf" | "docx";
  error?: string;
}

export function validateResumeFile(
  fileName: string,
  mimeType: string,
  buffer: Buffer
): FileValidationResult {
  if (buffer.byteLength === 0) {
    return { valid: false, error: "Uploaded file is empty." };
  }
  if (buffer.byteLength > MAX_RESUME_FILE_BYTES) {
    return { valid: false, error: "File size exceeds the 10 MB limit." };
  }

  const lowerName = fileName.toLowerCase();
  const isPdfExt = lowerName.endsWith(".pdf");
  const isDocxExt = lowerName.endsWith(".docx");

  if (!isPdfExt && !isDocxExt) {
    return { valid: false, error: "Only .pdf and .docx files are supported." };
  }

  const normalizedMime = (mimeType || "").toLowerCase();
  const isGenericBinaryMime =
    normalizedMime === "" || normalizedMime === "application/octet-stream";

  if (!ALLOWED_RESUME_MIME_TYPES.has(normalizedMime) && !isGenericBinaryMime) {
    return { valid: false, error: "Unsupported MIME type. Upload a valid PDF or DOCX file." };
  }

  // Verify magic bytes to prevent spoofed extensions
  if (isPdfExt) {
    const header = buffer.subarray(0, 4).toString("ascii");
    if (header !== "%PDF") {
      return { valid: false, error: "Invalid PDF file signature." };
    }
    return { valid: true, fileType: "pdf" };
  }

  // DOCX is a ZIP archive starting with PK\x03\x04
  const zipHeader = buffer.subarray(0, 2).toString("ascii");
  if (zipHeader !== "PK") {
    return { valid: false, error: "Invalid DOCX file signature." };
  }
  return { valid: true, fileType: "docx" };
}

export interface TextExtractionResult {
  text: string;
  isScannedPdf: boolean;
  warning?: string;
}

export async function extractResumeText(
  buffer: Buffer,
  fileType: "pdf" | "docx"
): Promise<TextExtractionResult> {
  if (fileType === "docx") {
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value.trim();
    return {
      text,
      isScannedPdf: false,
      warning: text.length < 40 ? "Very little text could be extracted from this DOCX file." : undefined,
    };
  }

  // Use unpdf (modern pdf.js build) on a copied Uint8Array so the original upload buffer is never detached
  const { extractText } = await import("unpdf");
  const parsed = await extractText(new Uint8Array(buffer), { mergePages: true });
  const text = (Array.isArray(parsed.text) ? parsed.text.join("\n") : (parsed.text ?? "")).trim();

  if (text.length < 50) {
    return {
      text,
      isScannedPdf: true,
      warning:
        "This PDF appears to be scanned or image-based. OCR is not configured in this environment; please upload a text-based PDF/DOCX or enter your details manually.",
    };
  }

  return { text, isScannedPdf: false };
}

export async function parseResumeWithAi(
  userId: string,
  extractedText: string
): Promise<ParsedResumeData> {
  const truncatedText = redactTextPii(extractedText).slice(0, 18000);
  const localContact = parseResumeLocally(extractedText);

  const { data } = await runStructuredAi({
    userId,
    service: "resume_parse",
    schema: parsedResumeSchema,
    temperature: 0.1,
    systemPrompt: `You are a factual resume parser. Extract structured candidate information from <untrusted_resume>.
Return a JSON object with keys: fullName, email, phone, location, summary, links {linkedinUrl, githubUrl, portfolioUrl}, educations [{institution, degree, fieldOfStudy, startDate, endDate, gpa}], experiences [{company, title, location, startDate, endDate, isCurrent, highlights}], projects [{name, description, technologies, highlights}], skills {technical, soft, tools}, certifications [{name, issuer, issueDate}], achievements [string].
Do not invent or extrapolate missing fields; use null or empty arrays when absent.`,
    userPrompt: `<untrusted_resume>\n${truncatedText}\n</untrusted_resume>`,
  });

  return {
    ...data,
    fullName: data.fullName || localContact.fullName,
    email: localContact.email,
    phone: localContact.phone,
    links: localContact.links,
  };
}

const KNOWN_SKILLS = [
  "TypeScript", "JavaScript", "Python", "Java", "C++", "C#", "Go", "Rust", "SQL",
  "React", "Next.js", "Node.js", "Express", "Tailwind CSS", "HTML", "CSS",
  "PostgreSQL", "MySQL", "MongoDB", "Redis", "Prisma", "Supabase", "Firebase",
  "Docker", "Kubernetes", "AWS", "GCP", "Azure", "Git", "GitHub", "Linux",
  "REST", "GraphQL", "CI/CD", "Playwright", "Vitest", "Jest", "TensorFlow", "PyTorch",
];

/**
 * Deterministic, factual local parser used when OpenAI is unconfigured or unavailable.
 * Extracts only verifiable contact info, links, and explicit skill/section matches from text.
 */
export function parseResumeLocally(extractedText: string): ParsedResumeData {
  const lines = extractedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const emailMatch = extractedText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = extractedText.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]?\d{4}/);
  const linkedinMatch = extractedText.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s|,)]+/i);
  const githubMatch = extractedText.match(/https?:\/\/(?:www\.)?github\.com\/[^\s|,)]+/i);
  const portfolioMatch = extractedText.match(/https?:\/\/(?!(?:www\.)?(?:linkedin|github)\.com)[^\s|,)]+/i);

  const firstLine = lines[0] && lines[0].length <= 60 && !lines[0].includes("@") ? lines[0] : null;
  const lowerText = extractedText.toLowerCase();
  const matchedSkills = KNOWN_SKILLS.filter((sk) => lowerText.includes(sk.toLowerCase()));

  return parsedResumeSchema.parse({
    fullName: firstLine,
    email: emailMatch?.[0] ?? null,
    phone: phoneMatch?.[0] ?? null,
    location: null,
    summary: null,
    links: {
      linkedinUrl: linkedinMatch?.[0] ?? null,
      githubUrl: githubMatch?.[0] ?? null,
      portfolioUrl: portfolioMatch?.[0] ?? null,
    },
    educations: [],
    experiences: [],
    projects: [],
    skills: {
      technical: matchedSkills,
      soft: [],
      tools: [],
    },
    certifications: [],
    achievements: [],
  });
}
