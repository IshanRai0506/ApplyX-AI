/**
 * Returns the canonical base URL for authentication redirects and callbacks.
 * Uses NEXT_PUBLIC_APP_URL in production and preserves localhost in development.
 */
export function getCanonicalAppUrl(fallbackOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");

  if (typeof window !== "undefined") {
    // In local development, preserve the active localhost origin
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      return window.location.origin;
    }
    if (configured && !configured.includes("localhost")) {
      return configured;
    }
    return window.location.origin;
  }

  if (configured) {
    if (process.env.NODE_ENV === "production" && configured.includes("localhost") && fallbackOrigin) {
      return fallbackOrigin.replace(/\/+$/, "");
    }
    return configured;
  }

  if (fallbackOrigin) {
    return fallbackOrigin.replace(/\/+$/, "");
  }

  return process.env.NODE_ENV === "production"
    ? "https://apply-x-ai.vercel.app"
    : "http://localhost:3000";
}

export function getAuthCallbackUrl(nextPath: string, fallbackOrigin?: string): string {
  const base = getCanonicalAppUrl(fallbackOrigin);
  const safeNext =
    nextPath.startsWith("/") &&
    !nextPath.startsWith("//") &&
    !nextPath.startsWith("/\\") &&
    !nextPath.includes("\r") &&
    !nextPath.includes("\n")
      ? nextPath
      : "/dashboard";
  return `${base}/api/auth/callback?next=${encodeURIComponent(safeNext)}`;
}
