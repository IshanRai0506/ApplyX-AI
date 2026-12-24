export type AtsBoardProvider =
  | "greenhouse"
  | "lever"
  | "ashby"
  | "workable"
  | "smartrecruiters";

const BOARD_IDENTIFIER_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * Curated ATS company-board identifiers for India-first and fresher discovery.
 *
 * Verification note (Stage 7D-D Part 1, 2026-12-18):
 * These identifiers were verified to return HTTP 200 with active India/fresher
 * listings on each provider's public ATS endpoint. Stronger official company
 * careers-page ownership confirmation remains pending for some entries.
 *
 * SmartRecruiters intentionally has no curated defaults and remains
 * environment-configured only.
 */
export const CURATED_ATS_BOARDS: Record<AtsBoardProvider, readonly string[]> = {
  greenhouse: [
    "groww",
    "razorpaysoftwareprivatelimited",
    "enterpret",
    "scopely",
    "mongodb",
    "zscaler",
    "databricks",
    "stripe",
    "rubrik",
    "druva",
  ],
  lever: ["meesho", "cred", "paytm", "hevodata", "zeta"],
  ashby: ["aiprise", "commure"],
  workable: ["apna", "youtrip", "fortanix"],
  smartrecruiters: ["Freshworks"],
};

function sanitizeBoardList(tokens: readonly string[]): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const raw of tokens) {
    const trimmed = raw.trim();
    if (!trimmed || !BOARD_IDENTIFIER_REGEX.test(trimmed)) {
      continue;
    }
    if (seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    valid.push(trimmed);
  }

  return valid;
}

/**
 * Resolves active ATS board identifiers for a provider:
 * - `envValue === undefined`: returns curated defaults for that provider.
 * - `envValue.trim() === ""`: explicitly disables that provider (`[]`).
 * - comma-separated `envValue`: uses the sanitized override list instead of defaults.
 */
export function getConfiguredBoards(
  provider: AtsBoardProvider,
  envValue: string | undefined
): string[] {
  if (envValue === undefined) {
    return sanitizeBoardList(CURATED_ATS_BOARDS[provider]);
  }

  if (envValue.trim() === "") {
    return [];
  }

  return sanitizeBoardList(envValue.split(","));
}
