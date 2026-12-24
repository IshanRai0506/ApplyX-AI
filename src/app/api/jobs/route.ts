import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireApiUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { createJobSchema, jobFilterSchema } from "@/lib/validations/job";
import { buildJobSearchWhere, getFreshnessCutoff } from "@/lib/jobs/search";
import {
  classifyJobLocation,
  computeJobFilterMetadata,
  inferJobCategory,
} from "@/lib/jobs/location-and-category";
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
    city,
    location,
    source,
    workMode,
    remoteScope,
    employmentType,
    experienceLevel,
    experienceBucket,
    category,
    techOnly,
    saved,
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

  if (country && country.toLowerCase() === "india") {
    andConditions.push({ indiaEligibilityTier: { lte: 2 } });
  } else if (country && country.toLowerCase() !== "all") {
    andConditions.push({
      OR: [
        { country: { contains: country, mode: "insensitive" } },
        { location: { contains: country, mode: "insensitive" } },
      ],
    });
  }

  if (city) {
    andConditions.push({
      OR: [
        { city: { contains: city, mode: "insensitive" } },
        { location: { contains: city, mode: "insensitive" } },
      ],
    });
  }
  if (category) {
    andConditions.push({ jobCategory: category });
  }
  if (experienceBucket) {
    andConditions.push({ experienceBuckets: { has: experienceBucket } });
  }
  if (remoteScope) {
    andConditions.push({ remoteScope });
  }
  if (techOnly) {
    andConditions.push({ isTechRole: true });
  }
  if (saved === true) {
    andConditions.push({
      savedBy: { some: { userId: auth.user.id } },
    });
  }

  const where: Prisma.JobWhereInput = {
    isExpired: false,
    AND: andConditions,
    ...(company ? { company: { contains: company, mode: "insensitive" } } : {}),
    ...(location ? { location: { contains: location, mode: "insensitive" } } : {}),
    ...(source ? { source } : {}),
    ...(workMode ? { workMode } : {}),
    ...(employmentType ? { employmentType } : {}),
    ...(experienceLevel ? { experienceLevel } : {}),
    ...(skill ? { skills: { has: skill } } : {}),
  };

  const normalizedCountry = country?.trim().toLowerCase();
  const isDefaultIndiaFirstMarket = !normalizedCountry || normalizedCountry === "all";
  const isDefaultIndiaFirstBestMatch = isDefaultIndiaFirstMarket && sort === "best_match";

  const orderBy: Prisma.JobOrderByWithRelationInput[] =
    sort === "best_match"
      ? isDefaultIndiaFirstBestMatch
        ? [
            { indiaEligibilityTier: "asc" },
            { postedAt: "desc" },
            { createdAt: "desc" },
            { id: "asc" },
          ]
        : [
            { postedAt: "desc" },
            { indiaEligibilityTier: "asc" },
            { createdAt: "desc" },
            { id: "asc" },
          ]
      : sort === "deadline" || sort === "closing_soon"
      ? [{ deadlineAt: "asc" }, { id: "asc" }]
      : sort === "salary"
      ? [{ salaryMax: "desc" }, { id: "asc" }]
      : sort === "remote"
      ? [{ workMode: "asc" }, { id: "asc" }]
      : sort === "title"
      ? [{ title: "asc" }, { id: "asc" }]
      : [{ createdAt: "desc" }, { id: "asc" }];

  const skip = (page - 1) * limit;

  const data = await withUserDb(auth.user.id, async (tx) => {
    const [jobs, total, profile] = await Promise.all([
      tx.job.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      tx.job.count({ where }),
      tx.profile.findUnique({
        where: { userId: auth.user.id },
        select: {
          location: true,
          preferences: { select: { countries: true, cities: true } },
        },
      }),
    ]);

    const jobIds = jobs.map((j) => j.id);
    const [savedIds, matches] =
      jobIds.length > 0
        ? await Promise.all([
            tx.savedJob.findMany({
              where: { userId: auth.user.id, jobId: { in: jobIds } },
              select: { jobId: true },
            }),
            tx.jobMatch.findMany({
              where: { userId: auth.user.id, jobId: { in: jobIds } },
              select: { jobId: true, overallScore: true },
            }),
          ])
        : [[], []];

    return { jobs, total, savedIds, matches, profile };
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
    const fallbackLoc = j.remoteScope
      ? null
      : classifyJobLocation(j.location || j.country, j.workMode === "REMOTE");
    const remoteScopeValue = j.remoteScope ?? fallbackLoc?.remoteScope ?? "REMOTE_UNKNOWN";
    const categoryValue =
      j.jobCategory ?? inferJobCategory(j.title, j.description, j.employmentType);

    return {
      ...j,
      isSaved: savedSet.has(j.id),
      matchScore: matchMap.get(j.id) ?? null,
      ageCategory: recency.ageCategory,
      recencyTier: recency.tier,
      remoteScope: remoteScopeValue,
      indiaEligibilityTier: j.indiaEligibilityTier,
      category: categoryValue,
      lastVerifiedAt: j.lastVerifiedAt ?? j.updatedAt,
    };
  });

  const defaultCountry =
    data.profile?.preferences?.countries?.[0] ||
    (data.profile?.location && /india/i.test(data.profile.location) ? "India" : null) ||
    "India";
  const defaultCity = data.profile?.preferences?.cities?.[0] || "";

  return NextResponse.json({
    jobs: enriched,
    marketDefaults: {
      country: defaultCountry,
      city: defaultCity,
    },
    pagination: {
      page,
      limit,
      total: data.total,
      totalPages: Math.max(1, Math.ceil(data.total / limit)),
      isCandidateWindowLimited: false,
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
  const filterMeta = computeJobFilterMetadata({
    title: parsed.data.title,
    description: parsed.data.description,
    location: parsed.data.location ?? null,
    workMode: parsed.data.workMode ?? null,
    employmentType: parsed.data.employmentType,
    experienceLevel: parsed.data.experienceLevel ?? null,
  });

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
        remoteScope: filterMeta.remoteScope,
        jobCategory: filterMeta.jobCategory,
        isTechRole: filterMeta.isTechRole,
        indiaEligibilityTier: filterMeta.indiaEligibilityTier,
        experienceBuckets: filterMeta.experienceBuckets,
      },
    })
  );

  return NextResponse.json({ job }, { status: 201 });
}
