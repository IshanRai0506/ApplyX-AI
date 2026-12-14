import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createJobSchema, jobFilterSchema } from "@/lib/validations/job";
import { buildJobSearchWhere, getFreshnessCutoff } from "@/lib/jobs/search";
import { detectAtsPlatform } from "@/services/applications/readiness";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(request.url);
  const rawParams = Object.fromEntries(url.searchParams.entries());
  const parsed = jobFilterSchema.safeParse(rawParams);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid filter parameters", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const {
    q,
    company,
    country,
    location,
    source,
    workMode,
    employmentType,
    experienceLevel,
    skill,
    freshness,
    sort,
    page,
    limit,
  } = parsed.data;

  const freshnessCutoff = getFreshnessCutoff(freshness);
  const searchWhere = buildJobSearchWhere(q);

  const andConditions: Prisma.JobWhereInput[] = [
    { OR: [{ isPublic: true }, { userId: auth.user.id }] },
  ];
  if (searchWhere) {
    andConditions.push(searchWhere);
  }
  if (freshnessCutoff) {
    andConditions.push({
      OR: [
        { postedAt: { gte: freshnessCutoff } },
        { postedAt: null, createdAt: { gte: freshnessCutoff } },
      ],
    });
  }

  const where: Prisma.JobWhereInput = {
    isExpired: false,
    AND: andConditions,
    ...(company ? { company: { contains: company, mode: "insensitive" } } : {}),
    ...(country ? { country: { contains: country, mode: "insensitive" } } : {}),
    ...(location ? { location: { contains: location, mode: "insensitive" } } : {}),
    ...(source ? { source } : {}),
    ...(workMode ? { workMode } : {}),
    ...(employmentType ? { employmentType } : {}),
    ...(experienceLevel ? { experienceLevel } : {}),
    ...(skill ? { skills: { has: skill } } : {}),
  };

  const orderBy: Prisma.JobOrderByWithRelationInput =
    sort === "deadline" || sort === "closing_soon"
      ? { deadlineAt: "asc" }
      : sort === "salary"
      ? { salaryMax: "desc" }
      : sort === "remote"
      ? { workMode: "asc" }
      : sort === "title"
      ? { title: "asc" }
      : { createdAt: "desc" };

  const skip = (page - 1) * limit;

  const data = await withUserDb(auth.user.id, async (tx) => {
    const [jobs, total, savedIds, matches] = await Promise.all([
      tx.job.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      tx.job.count({ where }),
      tx.savedJob.findMany({
        where: { userId: auth.user.id },
        select: { jobId: true },
      }),
      tx.jobMatch.findMany({
        where: { userId: auth.user.id },
        select: { jobId: true, overallScore: true },
      }),
    ]);

    return { jobs, total, savedIds, matches };
  });

  const savedSet = new Set(data.savedIds.map((s) => s.jobId));
  const matchMap = new Map(data.matches.map((m) => [m.jobId, m.overallScore]));

  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

  const getRecencyInfo = (postedAt: Date | null) => {
    if (!postedAt) return { ageCategory: "UNKNOWN" as const, tier: 2 };
    const ageMs = Math.max(0, nowMs - postedAt.getTime());
    if (ageMs <= sevenDaysMs) return { ageCategory: "RECENT_7D" as const, tier: 0 };
    if (ageMs <= fourteenDaysMs) return { ageCategory: "RECENT_14D" as const, tier: 1 };
    return { ageCategory: "OLDER" as const, tier: 2 };
  };

  const enriched = data.jobs.map((j) => {
    const recency = getRecencyInfo(j.postedAt);
    return {
      ...j,
      isSaved: savedSet.has(j.id),
      matchScore: matchMap.get(j.id) ?? null,
      ageCategory: recency.ageCategory,
      recencyTier: recency.tier,
      lastVerifiedAt: j.lastVerifiedAt ?? j.updatedAt,
    };
  });

  if (sort === "best_match") {
    enriched.sort((a, b) => {
      if (a.recencyTier !== b.recencyTier) return a.recencyTier - b.recencyTier;
      return (b.matchScore ?? -1) - (a.matchScore ?? -1);
    });
  }

  return NextResponse.json({
    jobs: enriched,
    pagination: {
      page,
      limit,
      total: data.total,
      totalPages: Math.max(1, Math.ceil(data.total / limit)),
    },
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = createJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid job data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const ats = detectAtsPlatform(parsed.data.applicationUrl);

  const job = await withUserDb(auth.user.id, (tx) =>
    tx.job.create({
      data: {
        userId: auth.user.id,
        isPublic: false,
        title: parsed.data.title,
        company: parsed.data.company,
        location: parsed.data.location ?? null,
        workMode: parsed.data.workMode ?? null,
        employmentType: parsed.data.employmentType,
        experienceLevel: parsed.data.experienceLevel ?? null,
        salaryRange: parsed.data.salaryRange ?? null,
        description: parsed.data.description,
        applicationUrl: parsed.data.applicationUrl || null,
        atsPlatform: ats.platform,
        source: "MANUAL",
        skills: parsed.data.skills,
        postedAt: new Date(),
        deadlineAt: parsed.data.deadlineAt ? new Date(parsed.data.deadlineAt) : null,
      },
    })
  );

  return NextResponse.json({ job }, { status: 201 });
}
