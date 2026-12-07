import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";

const saveJobSchema = z.object({
  jobId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = saveJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
  }

  const saved = await withUserDb(auth.user.id, async (tx) => {
    const job = await tx.job.findFirst({
      where: {
        id: parsed.data.jobId,
        OR: [{ isPublic: true }, { userId: auth.user.id }],
      },
    });
    if (!job) return null;

    return tx.savedJob.upsert({
      where: { userId_jobId: { userId: auth.user.id, jobId: job.id } },
      update: {},
      create: { userId: auth.user.id, jobId: job.id },
    });
  });

  if (!saved) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({ saved: true });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = saveJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
  }

  await withUserDb(auth.user.id, (tx) =>
    tx.savedJob.deleteMany({
      where: { userId: auth.user.id, jobId: parsed.data.jobId },
    })
  );

  return NextResponse.json({ saved: false });
}
