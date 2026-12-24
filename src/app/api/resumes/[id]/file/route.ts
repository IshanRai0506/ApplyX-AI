import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function sanitizeFilename(name: string | null | undefined): string {
  const base = (name ?? "resume.pdf").replace(/[\r\n"\\]/g, "_").trim();
  return base || "resume.pdf";
}

/**
 * Authenticated same-origin proxy for private resume files.
 * Preserves private Supabase Storage buckets and avoids exposing long-lived URLs or
 * triggering cross-origin iframe / CSP framing blocks inside the preview modal.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resume ID" }, { status: 400 });
  }

  const resume = await withUserDb(auth.user.id, (tx) =>
    tx.resume.findFirst({ where: { id, userId: auth.user.id } })
  );

  if (!resume) {
    return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  }

  if (!resume.storagePath) {
    return NextResponse.json(
      { error: "Resume file is not stored in private storage." },
      { status: 404 }
    );
  }

  if (
    !resume.storagePath.startsWith(`${auth.user.id}/`) ||
    resume.storagePath.includes("..")
  ) {
    return NextResponse.json(
      { error: "Invalid resume storage path." },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Storage service is not configured." },
      { status: 503 }
    );
  }

  const { data, error } = await admin.storage
    .from("resumes")
    .download(resume.storagePath);

  if (error || !data) {
    return NextResponse.json(
      { error: "Could not retrieve resume file from storage." },
      { status: 404 }
    );
  }

  const arrayBuffer = await data.arrayBuffer();
  const isPdf =
    resume.fileMimeType === "application/pdf" ||
    resume.fileName?.toLowerCase().endsWith(".pdf") ||
    data.type === "application/pdf";
  const wantsDownload = new URL(request.url).searchParams.get("download") === "1";
  // Only allow inline rendering for PDFs; force download + generic MIME for all other types to prevent inline XSS
  const allowInline = isPdf && !wantsDownload;
  const contentType = isPdf
    ? "application/pdf"
    : wantsDownload
    ? resume.fileMimeType || "application/octet-stream"
    : "application/octet-stream";

  const filename = sanitizeFilename(resume.fileName);

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${allowInline ? "inline" : "attachment"}; filename="${filename}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
