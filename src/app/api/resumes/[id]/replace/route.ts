import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hasExternalAiConsent } from "@/lib/ai-consent";
import { requireApiUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { withUserDb } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { AiNotConfiguredError } from "@/services/ai/client";
import {
  extractResumeText,
  MAX_RESUME_FILE_BYTES,
  parseResumeLocally,
  parseResumeWithAi,
  validateResumeFile,
} from "@/services/resume/parser";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resume ID" }, { status: 400 });
  }

  const rl = await checkRateLimit(`resume_replace:${auth.user.id}`, {
    requests: 10,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded. Try again shortly." }, { status: 429 });
  }

  const existing = await withUserDb(auth.user.id, (tx) =>
    tx.resume.findFirst({ where: { id, userId: auth.user.id } })
  );
  if (!existing) {
    return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  }

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Replacement resume file is required." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "Uploaded file is empty." }, { status: 400 });
  }
  if (file.size > MAX_RESUME_FILE_BYTES) {
    return NextResponse.json({ error: "File size exceeds the 10 MB limit." }, { status: 413 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const validation = validateResumeFile(file.name, file.type, buffer);
  if (!validation.valid || !validation.fileType) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const canonicalMimeType =
    validation.fileType === "pdf"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const newStoragePath = `${auth.user.id}/${Date.now()}-${safeFileName}`;
  const admin = createSupabaseAdminClient();

  // Upload new file BEFORE deleting the previous file so failed uploads never lose the original
  let storedPath: string | null = existing.storagePath;
  if (admin) {
    const { error: uploadError } = await admin.storage
      .from("resumes")
      .upload(newStoragePath, buffer, {
        contentType: canonicalMimeType,
        upsert: false,
      });

    if (uploadError) {
      logger.error("Replacement resume storage upload failed", {
        userId: auth.user.id,
        resumeId: existing.id,
        error: uploadError.message,
      });
      return NextResponse.json(
        { error: "Failed to upload replacement file. Your original resume was preserved." },
        { status: 500 }
      );
    }
    storedPath = newStoragePath;
  }

  let extractedText = "";
  let isScannedPdf = false;
  let warning: string | undefined;
  try {
    const extraction = await extractResumeText(buffer, validation.fileType);
    extractedText = extraction.text;
    isScannedPdf = extraction.isScannedPdf;
    warning = extraction.warning;
  } catch {
    warning = "Could not extract text automatically. Your replacement file was saved.";
  }

  let parsedData: unknown = null;
  let parseStatus = isScannedPdf ? "FAILED" : "PENDING";
  let parseError: string | null = warning ?? null;

  const aiConsentRequested =
    formData?.get("aiConsent") === "true" || hasExternalAiConsent(request, undefined, auth.user);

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
        parsedData = parseResumeLocally(extractedText);
        parseStatus = "PARSED_LOCAL";
        parseError =
          err instanceof AiNotConfiguredError
            ? `${err.message} Used deterministic local extraction.`
            : "AI parsing temporarily unavailable; used local extraction.";
      }
    }
  }

  try {
    const updated = await withUserDb(auth.user.id, (tx) =>
      tx.resume.update({
        where: { id: existing.id },
        data: {
          fileName: safeFileName,
          fileMimeType: canonicalMimeType,
          fileSizeBytes: buffer.byteLength,
          storagePath: storedPath,
          extractedText: extractedText || null,
          parsedData: parsedData ? (parsedData as object) : undefined,
          parseStatus,
          parseError,
          isVerified: false,
        },
      })
    );

    // Only delete the previous file after DB update succeeds
    if (admin && existing.storagePath && existing.storagePath !== storedPath) {
      await admin.storage.from("resumes").remove([existing.storagePath]).catch(() => {});
    }

    return NextResponse.json({ resume: updated, warning });
  } catch (err) {
    // Roll back newly uploaded file if DB update failed so no orphan remains and original stays intact
    if (admin && storedPath && storedPath !== existing.storagePath) {
      await admin.storage.from("resumes").remove([storedPath]).catch(() => {});
    }
    logger.error("Replacement resume DB update failed", {
      userId: auth.user.id,
      resumeId: existing.id,
      error: err instanceof Error ? err.message : "Unknown",
    });
    return NextResponse.json(
      { error: "Could not save replacement resume metadata. Original resume preserved." },
      { status: 500 }
    );
  }
}
