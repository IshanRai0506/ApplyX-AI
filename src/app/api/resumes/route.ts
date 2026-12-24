import { NextResponse, type NextRequest } from "next/server";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser, ensureUserProfile } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  extractResumeText,
  MAX_RESUME_FILE_BYTES,
  parseResumeLocally,
  parseResumeWithAi,
  validateResumeFile,
} from "@/services/resume/parser";
import { AiNotConfiguredError } from "@/services/ai/client";
import { logger } from "@/lib/logger";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const resumes = await withUserDb(auth.user.id, (tx) =>
    tx.resume.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: "desc" },
      include: { versions: { orderBy: { versionNumber: "desc" } } },
    })
  );

  return NextResponse.json({ resumes });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`resume_upload:${auth.user.id}`, {
    requests: 10,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for resume uploads. Please wait a few minutes." },
      { status: 429 }
    );
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const file = formData.get("file");
  const titleInput = (formData.get("title") as string | null)?.trim();

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Resume file is required." }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ error: "Uploaded file is empty." }, { status: 400 });
  }
  if (file.size > MAX_RESUME_FILE_BYTES) {
    return NextResponse.json({ error: "File size exceeds the 10 MB limit." }, { status: 413 });
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const validation = validateResumeFile(file.name, file.type, buffer);
  if (!validation.valid || !validation.fileType) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const canonicalMimeType =
    validation.fileType === "pdf"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");

  const existingDuplicate = await withUserDb(auth.user.id, (tx) =>
    tx.resume.findFirst({
      where: {
        userId: auth.user.id,
        fileName: safeFileName,
        fileSizeBytes: buffer.length,
      },
      select: { id: true, title: true },
    })
  );

  if (existingDuplicate) {
    return NextResponse.json(
      {
        error: `Resume "${file.name}" (${Math.max(1, Math.round(buffer.length / 1024))} KB) is already uploaded as "${existingDuplicate.title}".`,
        duplicateResumeId: existingDuplicate.id,
      },
      { status: 409 }
    );
  }

  const profile = await ensureUserProfile(auth.user);
  const storagePath = `${auth.user.id}/${Date.now()}-${safeFileName}`;

  // Upload to private Supabase Storage bucket if configured
  const admin = createSupabaseAdminClient();
  let storedPath: string | null = null;
  if (admin) {
    const { error: uploadError } = await admin.storage
      .from("resumes")
      .upload(storagePath, buffer, {
        contentType: canonicalMimeType,
        upsert: false,
      });

    if (uploadError) {
      logger.error("Storage upload failed", { userId: auth.user.id, error: uploadError.message });
      return NextResponse.json(
        { error: "Failed to store resume file securely in private storage." },
        { status: 500 }
      );
    }
    storedPath = storagePath;
  }

  // Extract text
  let extractedText = "";
  let isScannedPdf = false;
  let warning: string | undefined;
  try {
    const extraction = await extractResumeText(buffer, validation.fileType);
    extractedText = extraction.text;
    isScannedPdf = extraction.isScannedPdf;
    warning = extraction.warning;
  } catch (err) {
    logger.warn("Resume text extraction failed", {
      userId: auth.user.id,
      error: err instanceof Error ? err.message : "Unknown",
    });
    warning = "Could not extract text automatically. You can still enter your profile manually.";
  }

  // Parse structured candidate data with Gemini AI if text is available and consented
  let parsedData: unknown = null;
  let parseStatus = isScannedPdf ? "FAILED" : "PENDING";
  let parseError: string | null = warning ?? null;

  const aiConsentRequested =
    formData.get("aiConsent") === "true" || hasExternalAiConsent(request, undefined, auth.user);

  if (!isScannedPdf && extractedText.length >= 40) {
    if (!aiConsentRequested) {
      parsedData = parseResumeLocally(extractedText);
      parseStatus = "PARSED_LOCAL";
      parseError =
        "Parsed locally without sending your resume to an external AI provider (consent not granted).";
    } else {
      try {
        parsedData = await parseResumeWithAi(auth.user.id, extractedText);
        parseStatus = "PARSED";
        parseError = null;
      } catch (err) {
        // Deterministic local extraction fallback so valid resumes are never marked FAILED
        parsedData = parseResumeLocally(extractedText);
        parseStatus = "PARSED_LOCAL";
        parseError =
          err instanceof AiNotConfiguredError
            ? `${err.message} Used deterministic local extraction—review and complete fields before verifying.`
            : "AI parsing temporarily unavailable; used local extraction. Review extracted text and complete fields.";
      }
    }
  }

  let resume;
  try {
    resume = await withUserDb(auth.user.id, (tx) =>
      tx.resume.create({
        data: {
          userId: auth.user.id,
          profileId: profile.id,
          title: titleInput || file.name.replace(/\.(pdf|docx)$/i, ""),
          fileName: safeFileName,
          fileMimeType: canonicalMimeType,
          fileSizeBytes: buffer.byteLength,
          storagePath: storedPath,
          extractedText: extractedText || null,
          parsedData: parsedData ? (parsedData as object) : undefined,
          isVerified: false,
          ocrUsed: false,
          parseStatus,
          parseError,
        },
      })
    );
  } catch (err) {
    // Clean up newly uploaded private file so failed DB inserts never leave orphans
    if (admin && storedPath) {
      await admin.storage.from("resumes").remove([storedPath]).catch(() => {});
    }
    logger.error("Resume DB create failed", {
      userId: auth.user.id,
      error: err instanceof Error ? err.message : "Unknown",
    });
    return NextResponse.json({ error: "Failed to save resume record." }, { status: 500 });
  }

  return NextResponse.json(
    {
      resume,
      storageConfigured: Boolean(admin),
      warning: parseError,
    },
    { status: 201 }
  );
}
