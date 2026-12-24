export type SourceIntegrationType =
  | "OFFICIAL_API"
  | "PUBLIC_FEED_RSS"
  | "PUBLIC_ATS_ENDPOINT"
  | "PARTNER_API_CREDENTIALS";

export interface DiscoverySourceMetadata {
  readonly id: string;
  readonly displayName: string;
  readonly integrationType: SourceIntegrationType;
  readonly requiresCredentials: boolean;
  readonly envKeys: readonly string[];
  readonly indiaFocus: "HIGH" | "MEDIUM" | "LOW";
  readonly recommendedIntervalHours: number;
  readonly officialUrl: string;
}

/**
 * Canonical registry of all implemented discovery providers in ApplyX AI.
 * Used by source health reporting and future admin monitoring dashboards.
 */
export const DISCOVERY_SOURCE_REGISTRY: readonly DiscoverySourceMetadata[] = [
  {
    id: "GREENHOUSE",
    displayName: "Greenhouse Public Boards",
    integrationType: "PUBLIC_ATS_ENDPOINT",
    requiresCredentials: false,
    envKeys: ["GREENHOUSE_BOARDS"],
    indiaFocus: "HIGH",
    recommendedIntervalHours: 12,
    officialUrl: "https://boards-api.greenhouse.io",
  },
  {
    id: "LEVER",
    displayName: "Lever Public Postings",
    integrationType: "PUBLIC_ATS_ENDPOINT",
    requiresCredentials: false,
    envKeys: ["LEVER_BOARDS"],
    indiaFocus: "HIGH",
    recommendedIntervalHours: 12,
    officialUrl: "https://api.lever.co",
  },
  {
    id: "ASHBY",
    displayName: "Ashby Public Job Boards",
    integrationType: "PUBLIC_ATS_ENDPOINT",
    requiresCredentials: false,
    envKeys: ["ASHBY_BOARDS"],
    indiaFocus: "HIGH",
    recommendedIntervalHours: 12,
    officialUrl: "https://api.ashbyhq.com",
  },
  {
    id: "WORKABLE",
    displayName: "Workable Public Accounts",
    integrationType: "PUBLIC_ATS_ENDPOINT",
    requiresCredentials: false,
    envKeys: ["WORKABLE_BOARDS"],
    indiaFocus: "HIGH",
    recommendedIntervalHours: 12,
    officialUrl: "https://apply.workable.com",
  },
  {
    id: "SMARTRECRUITERS",
    displayName: "SmartRecruiters Public Postings",
    integrationType: "PUBLIC_ATS_ENDPOINT",
    requiresCredentials: false,
    envKeys: ["SMARTRECRUITERS_BOARDS"],
    indiaFocus: "MEDIUM",
    recommendedIntervalHours: 12,
    officialUrl: "https://api.smartrecruiters.com",
  },
  {
    id: "REMOTIVE",
    displayName: "Remotive Public API",
    integrationType: "OFFICIAL_API",
    requiresCredentials: false,
    envKeys: [],
    indiaFocus: "MEDIUM",
    recommendedIntervalHours: 24,
    officialUrl: "https://remotive.com/api/remote-jobs",
  },
  {
    id: "ARBEITNOW",
    displayName: "Arbeitnow Public API",
    integrationType: "OFFICIAL_API",
    requiresCredentials: false,
    envKeys: [],
    indiaFocus: "LOW",
    recommendedIntervalHours: 24,
    officialUrl: "https://www.arbeitnow.com/api/job-board-api",
  },
  {
    id: "REMOTEOK",
    displayName: "Remote OK Public API",
    integrationType: "OFFICIAL_API",
    requiresCredentials: false,
    envKeys: [],
    indiaFocus: "LOW",
    recommendedIntervalHours: 24,
    officialUrl: "https://remoteok.com/api",
  },
  {
    id: "HIMALAYAS",
    displayName: "Himalayas Public API",
    integrationType: "OFFICIAL_API",
    requiresCredentials: false,
    envKeys: [],
    indiaFocus: "MEDIUM",
    recommendedIntervalHours: 24,
    officialUrl: "https://himalayas.app/jobs/api",
  },
  {
    id: "JOBICY",
    displayName: "Jobicy Public Remote API",
    integrationType: "OFFICIAL_API",
    requiresCredentials: false,
    envKeys: [],
    indiaFocus: "MEDIUM",
    recommendedIntervalHours: 24,
    officialUrl: "https://jobicy.com/api/v2/remote-jobs",
  },
  {
    id: "WEWORKREMOTELY",
    displayName: "We Work Remotely RSS Feed",
    integrationType: "PUBLIC_FEED_RSS",
    requiresCredentials: false,
    envKeys: [],
    indiaFocus: "MEDIUM",
    recommendedIntervalHours: 24,
    officialUrl: "https://weworkremotely.com/remote-jobs.rss",
  },
  {
    id: "ADZUNA_INDIA",
    displayName: "Adzuna India API",
    integrationType: "PARTNER_API_CREDENTIALS",
    requiresCredentials: true,
    envKeys: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"],
    indiaFocus: "HIGH",
    recommendedIntervalHours: 12,
    officialUrl: "https://api.adzuna.com",
  },
] as const;

export function getSourceMetadata(id: string): DiscoverySourceMetadata | undefined {
  return DISCOVERY_SOURCE_REGISTRY.find((s) => s.id === id);
}
