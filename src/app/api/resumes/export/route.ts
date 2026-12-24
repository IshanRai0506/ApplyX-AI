import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { tailoredResumeContentSchema } from "@/lib/validations/ai";
import {
  exportResumeToDocx,
  exportResumeToPdf,
  type ResumeTemplateId,
} from "@/services/resume/exporter";

const exportQuerySchema = z.object({
  versionId: z.string().uuid(),
  format: z.enum(["pdf", "docx"]).default("pdf"),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(request.url);
  const parsed = exportQuerySchema.safeParse({
    versionId: url.searchParams.get("versionId"),
    format: url.searchParams.get("format") ?? "pdf",
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid export parameters" }, { status: 400 });
  }

  const version = await withUserDb(auth.user.id, (tx) =>
    tx.resumeVersion.findFirst({
      where: { id: parsed.data.versionId, userId: auth.user.id },
    })
  );

  if (!version) {
    return NextResponse.json({ error: "Resume version not found" }, { status: 404 });
  }

  const contentParsed = tailoredResumeContentSchema.safeParse(version.contentJson);
  if (!contentParsed.success) {
    return NextResponse.json({ error: "Stored resume content is invalid." }, { status: 500 });
  }

  const safeTitle = version.title.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);

  if (parsed.data.format === "docx") {
    const buffer = await exportResumeToDocx(contentParsed.data);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${safeTitle}.docx"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const pdfBytes = await exportResumeToPdf(
    contentParsed.data,
    (version.templateId as ResumeTemplateId) || "ats-minimal"
  );
  return new NextResponse(new Uint8Array(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeTitle}.pdf"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
