import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const patchResumeSchema = z.object({
  isMaster: z.boolean().optional(),
  isVerified: z.boolean().optional(),
  title: z.string().trim().min(1).max(160).optional(),
  applyParsedToProfile: z.boolean().optional(),
});

export async function GET(
  _request: NextRequest,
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

  let signedUrl: string | null = null;
  if (
    resume.storagePath &&
    resume.storagePath.startsWith(`${auth.user.id}/`) &&
    !resume.storagePath.includes("..")
  ) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      // Short-lived 60-second signed URL for private bucket access
      const { data } = await admin.storage
        .from("resumes")
        .createSignedUrl(resume.storagePath, 60);
      signedUrl = data?.signedUrl ?? null;
    }
  }

  return NextResponse.json({ resume, signedUrl });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resume ID" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchResumeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updated = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.resume.findFirst({
      where: { id, userId: auth.user.id },
    });
    if (!existing) return null;

    if (parsed.data.isMaster) {
      await tx.resume.updateMany({
        where: { userId: auth.user.id },
        data: { isMaster: false },
      });
    }

    return tx.resume.update({
      where: { id: existing.id },
      data: {
        isMaster: parsed.data.isMaster ?? existing.isMaster,
        isVerified: parsed.data.isVerified ?? existing.isVerified,
        parseStatus: parsed.data.isVerified ? "VERIFIED" : existing.parseStatus,
        title: parsed.data.title ?? existing.title,
      },
    });
  });

  if (!updated) {
    return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  }

  return NextResponse.json({ resume: updated });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid resume ID" }, { status: 400 });
  }

  const resume = await withUserDb(auth.user.id, async (tx) => {
    const existing = await tx.resume.findFirst({
      where: { id, userId: auth.user.id },
    });
    if (!existing) return null;
    await tx.resume.deleteMany({ where: { id: existing.id, userId: auth.user.id } });
    return existing;
  });

  if (!resume) {
    return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  }

  // Only remove the private storage object after the DB record is deleted
  if (
    resume.storagePath &&
    resume.storagePath.startsWith(`${auth.user.id}/`) &&
    !resume.storagePath.includes("..")
  ) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      await admin.storage.from("resumes").remove([resume.storagePath]).catch(() => {});
    }
  }

  return NextResponse.json({ deleted: true });
}
