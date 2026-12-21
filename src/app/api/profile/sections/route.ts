import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiUser, ensureUserProfile } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import {
  certificationInputSchema,
  educationInputSchema,
  experienceInputSchema,
  preferencesInputSchema,
  projectInputSchema,
  skillInputSchema,
} from "@/lib/validations/profile";

const skillsAndProjectInputSchema = z.object({
  skills: z.array(skillInputSchema).max(50).optional().default([]),
  project: projectInputSchema.optional().nullable(),
});

const sectionRequestSchema = z.discriminatedUnion("section", [
  z.object({ section: z.literal("education"), data: educationInputSchema }),
  z.object({ section: z.literal("experience"), data: experienceInputSchema }),
  z.object({ section: z.literal("project"), data: projectInputSchema }),
  z.object({ section: z.literal("certification"), data: certificationInputSchema }),
  z.object({ section: z.literal("skill"), data: skillInputSchema }),
  z.object({ section: z.literal("preferences"), data: preferencesInputSchema }),
  z.object({
    section: z.literal("skills_and_project"),
    data: skillsAndProjectInputSchema,
  }),
]);

const deleteSectionSchema = z.object({
  section: z.enum(["education", "experience", "project", "certification", "skill"]),
  id: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = sectionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid section payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userId = auth.user.id;

  // Bulk atomic path for onboarding Step 5: 1 auth check + 1 DB transaction
  // (profile lookup/create, deduplicated skill createMany, and optional project create).
  if (parsed.data.section === "skills_and_project") {
    const seen = new Set<string>();
    const uniqueSkills = parsed.data.data.skills.filter((skill) => {
      const key = skill.name.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const projectInput = parsed.data.data.project ?? null;

    try {
      const saved = await withUserDb(userId, async (tx) => {
        let profile = await tx.profile.findUnique({
          where: { userId },
          select: { id: true },
        });
        if (!profile) {
          profile = await tx.profile.create({
            data: { userId, email: auth.user.email },
            select: { id: true },
          });
        }

        let skillsAdded = 0;
        if (uniqueSkills.length > 0) {
          const result = await tx.skill.createMany({
            data: uniqueSkills.map((skill) => ({
              ...skill,
              userId,
              profileId: profile.id,
            })),
            skipDuplicates: true,
          });
          skillsAdded = result.count;
        }

        const project = projectInput
          ? await tx.project.create({
              data: {
                ...projectInput,
                userId,
                profileId: profile.id,
              },
            })
          : null;

        return { skillsAdded, project };
      });

      return NextResponse.json({ item: saved }, { status: 201 });
    } catch {
      return NextResponse.json(
        { error: "Could not save skills and project right now. Please try again." },
        { status: 500 }
      );
    }
  }

  const profile = await ensureUserProfile(auth.user);

  const created = await withUserDb(userId, async (tx) => {
    switch (parsed.data.section) {
      case "education":
        return tx.education.create({
          data: { ...parsed.data.data, userId, profileId: profile.id },
        });
      case "experience":
        return tx.experience.create({
          data: { ...parsed.data.data, userId, profileId: profile.id },
        });
      case "project":
        return tx.project.create({
          data: { ...parsed.data.data, userId, profileId: profile.id },
        });
      case "certification":
        return tx.certification.create({
          data: { ...parsed.data.data, userId, profileId: profile.id },
        });
      case "skill":
        return tx.skill.upsert({
          where: {
            profileId_name: { profileId: profile.id, name: parsed.data.data.name },
          },
          update: { ...parsed.data.data },
          create: { ...parsed.data.data, userId, profileId: profile.id },
        });
      case "preferences":
        return tx.candidatePreference.upsert({
          where: { userId },
          update: { ...parsed.data.data },
          create: { ...parsed.data.data, userId, profileId: profile.id },
        });
    }
  });

  return NextResponse.json({ item: created }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = deleteSectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid delete request" }, { status: 400 });
  }

  const userId = auth.user.id;
  const { section, id } = parsed.data;

  const result = await withUserDb(userId, async (tx) => {
    switch (section) {
      case "education":
        return tx.education.deleteMany({ where: { id, userId } });
      case "experience":
        return tx.experience.deleteMany({ where: { id, userId } });
      case "project":
        return tx.project.deleteMany({ where: { id, userId } });
      case "certification":
        return tx.certification.deleteMany({ where: { id, userId } });
      case "skill":
        return tx.skill.deleteMany({ where: { id, userId } });
    }
  });

  if (result.count === 0) {
    return NextResponse.json({ error: "Item not found or unauthorized" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true });
}
