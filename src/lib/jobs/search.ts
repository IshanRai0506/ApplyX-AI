import type { Prisma } from "@prisma/client";

export type FreshnessFilter = "24h" | "3d" | "7d" | "14d" | "30d" | "all";

const FRESHNESS_DAYS: Record<Exclude<FreshnessFilter, "all">, number> = {
  "24h": 1,
  "3d": 3,
  "7d": 7,
  "14d": 14,
  "30d": 30,
};

export function getFreshnessCutoff(
  freshness: FreshnessFilter | undefined,
  now = new Date()
): Date | null {
  if (!freshness || freshness === "all") return null;
  const days = FRESHNESS_DAYS[freshness];
  if (!days) return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export interface ParsedJobSearchQuery {
  titleQuery: string | null;
  companyQuery: string | null;
  tokens: string[];
}

export function parseJobSearchQuery(rawQuery?: string | null): ParsedJobSearchQuery {
  const trimmed = rawQuery?.trim() ?? "";
  if (!trimmed) {
    return { titleQuery: null, companyQuery: null, tokens: [] };
  }

  const atMatch = trimmed.match(/^(.+?)\s+at\s+(.+)$/i);
  if (atMatch) {
    const titleQuery = (atMatch[1] ?? "").trim();
    const companyQuery = (atMatch[2] ?? "").trim();
    if (titleQuery && companyQuery) {
      const tokens = `${titleQuery} ${companyQuery}`
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      return { titleQuery, companyQuery, tokens };
    }
  }

  const tokens = trimmed
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  return {
    titleQuery: null,
    companyQuery: null,
    tokens: tokens.length > 0 ? tokens : [trimmed.toLowerCase()],
  };
}

export function buildJobSearchWhere(rawQuery?: string | null): Prisma.JobWhereInput | undefined {
  const parsed = parseJobSearchQuery(rawQuery);
  if (parsed.titleQuery && parsed.companyQuery) {
    return {
      AND: [
        {
          OR: [
            { title: { contains: parsed.titleQuery, mode: "insensitive" } },
            { description: { contains: parsed.titleQuery, mode: "insensitive" } },
          ],
        },
        { company: { contains: parsed.companyQuery, mode: "insensitive" } },
      ],
    };
  }

  if (parsed.tokens.length === 0) return undefined;

  return {
    AND: parsed.tokens.map((token) => ({
      OR: [
        { title: { contains: token, mode: "insensitive" } },
        { company: { contains: token, mode: "insensitive" } },
        { description: { contains: token, mode: "insensitive" } },
      ],
    })),
  };
}
