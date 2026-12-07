import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser, ensureUserProfile } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { parsedResumeSchema } from "@/lib/validations/ai";
import { isSafeHttpUrl } from "@/lib/utils";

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

  const body = await request.json().catch(() => null);
  const parsed = parsedResumeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reviewed resume data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const profile = await ensureUserProfile(auth.user);
  const data = parsed.data;
  const userId = auth.user.id;

  const result = await withUserDb(userId, async (tx) => {
    const resume = await tx.resume.findFirst({ where: { id, userId } });
    if (!resume) return null;

    await tx.profile.update({
      where: { id: profile.id },
      data: {
        ...(data.fullName ? { fullName: data.fullName } : {}),
        ...(data.phone ? { phone: data.phone } : {}),
        ...(data.location ? { location: data.location } : {}),
        ...(data.summary
          ? { summary: data.summary, summaryProvenance: "USER_APPROVED" }
          : {}),
        ...(isSafeHttpUrl(data.links?.linkedinUrl) ? { linkedinUrl: data.links.linkedinUrl } : {}),
        ...(isSafeHttpUrl(data.links?.githubUrl) ? { githubUrl: data.links.githubUrl } : {}),
        ...(isSafeHttpUrl(data.links?.portfolioUrl) ? { portfolioUrl: data.links.portfolioUrl } : {}),
        ...(data.achievements.length > 0 ? { achievements: data.achievements } : {}),
      },
    });

    for (const [idx, edu] of data.educations.entries()) {
      await tx.education.create({
        data: {
          userId,
          profileId: profile.id,
          institution: edu.institution,
          degree: edu.degree,
          fieldOfStudy: edu.fieldOfStudy ?? null,
          startDate: edu.startDate ?? null,
          endDate: edu.endDate ?? null,
          gpa: edu.gpa ?? null,
          displayOrder: idx,
          provenance: "USER_APPROVED",
          verified: true,
        },
      });
    }

    for (const [idx, exp] of data.experiences.entries()) {
      await tx.experience.create({
        data: {
          userId,
          profileId: profile.id,
          company: exp.company,
          title: exp.title,
          location: exp.location ?? null,
          startDate: exp.startDate ?? null,
          endDate: exp.endDate ?? null,
          isCurrent: exp.isCurrent ?? false,
          highlights: exp.highlights,
          displayOrder: idx,
          provenance: "USER_APPROVED",
          verified: true,
        },
      });
    }

    for (const [idx, proj] of data.projects.entries()) {
      await tx.project.create({
        data: {
          userId,
          profileId: profile.id,
          name: proj.name,
          description: proj.description ?? null,
          technologies: proj.technologies,
          highlights: proj.highlights,
          displayOrder: idx,
          provenance: "USER_APPROVED",
          verified: true,
        },
      });
    }

    const allSkills: Array<{ name: string; category: string }> = [
      ...data.skills.technical.map((name) => ({ name, category: "TECHNICAL" })),
      ...data.skills.soft.map((name) => ({ name, category: "SOFT" })),
      ...data.skills.tools.map((name) => ({ name, category: "TOOL" })),
    ];

    for (const [idx, sk] of allSkills.entries()) {
      const trimmed = sk.name.trim();
      if (!trimmed) continue;
      await tx.skill.upsert({
        where: { profileId_name: { profileId: profile.id, name: trimmed } },
        update: { provenance: "USER_APPROVED", verified: true },
        create: {
          userId,
          profileId: profile.id,
          name: trimmed,
          category: sk.category,
          displayOrder: idx,
          provenance: "USER_APPROVED",
          verified: true,
        },
      });
    }

    for (const [idx, cert] of data.certifications.entries()) {
      await tx.certification.create({
        data: {
          userId,
          profileId: profile.id,
          name: cert.name,
          issuer: cert.issuer || "Unknown",
          issueDate: cert.issueDate ?? null,
          displayOrder: idx,
          provenance: "USER_APPROVED",
          verified: true,
        },
      });
    }

    return tx.resume.update({
      where: { id: resume.id },
      data: {
        isVerified: true,
        parseStatus: "VERIFIED",
        parsedData: data as object,
      },
    });
  });

  if (!result) {
    return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  }

  return NextResponse.json({ resume: result, applied: true });
}
