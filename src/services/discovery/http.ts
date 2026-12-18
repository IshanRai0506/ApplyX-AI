export type HttpErrorKind =
  | "HTTP_PERMANENT"
  | "HTTP_TRANSIENT"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "NETWORK"
  | "INVALID_JSON";

export type HttpJsonResult<T> =
  | {
      ok: true;
      status: number;
      data: T;
    }
  | {
      ok: false;
      kind: HttpErrorKind;
      status?: number;
      message: string;
    };

export interface FetchJsonRetryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_BASE_DELAY_MS = 250;
const MAX_RETRY_DELAY_MS = 5_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RETRY_DELAY_MS, seconds * 1000);
    }
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const delta = Math.max(0, parsedDate - Date.now());
    return Math.min(MAX_RETRY_DELAY_MS, delta);
  }

  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function computeBackoffMs(
  attempt: number,
  baseDelayMs: number,
  retryAfterHeader: string | null,
  random: () => number
): number {
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  if (retryAfterMs !== null) {
    return retryAfterMs;
  }
  const exp = baseDelayMs * Math.pow(2, attempt);
  const jitter = Math.floor(Math.max(0, Math.min(1, random())) * 150);
  return Math.min(MAX_RETRY_DELAY_MS, exp + jitter);
}

export async function fetchJsonWithRetry<T>(
  url: string,
  options: FetchJsonRetryOptions = {}
): Promise<HttpJsonResult<T>> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const fetchFn = options.fetchImpl ?? fetch;
  const sleepFn = options.sleep ?? defaultSleep;
  const randomFn = options.random ?? Math.random;

  let lastError: HttpJsonResult<T> = {
    ok: false,
    kind: "NETWORK",
    message: "Request failed",
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const res = await fetchFn(url, {
        signal: controller.signal,
        headers: options.headers,
        cache: "no-store",
      });

      if (!res.ok) {
        const retryAfter = res.headers?.get?.("retry-after") ?? null;
        if (isRetryableStatus(res.status)) {
          lastError = {
            ok: false,
            kind: res.status === 429 ? "RATE_LIMITED" : "HTTP_TRANSIENT",
            status: res.status,
            message: `HTTP ${res.status}`,
          };
          if (attempt < maxRetries) {
            await sleepFn(computeBackoffMs(attempt, baseDelayMs, retryAfter, randomFn));
            continue;
          }
          return lastError;
        }

        // Permanent HTTP failure (400, 401, 403, 404, etc.) - never retry
        return {
          ok: false,
          kind: "HTTP_PERMANENT",
          status: res.status,
          message: `HTTP ${res.status}`,
        };
      }

      try {
        const data = (await res.json()) as T;
        return {
          ok: true,
          status: res.status,
          data,
        };
      } catch {
        // Invalid JSON is not a transient network error - never retry
        return {
          ok: false,
          kind: "INVALID_JSON",
          status: res.status,
          message: "Invalid JSON response",
        };
      }
    } catch (err) {
      const isAbort =
        timedOut ||
        (err instanceof Error && err.name === "AbortError");
      lastError = {
        ok: false,
        kind: isAbort ? "TIMEOUT" : "NETWORK",
        message: isAbort
          ? `Request timed out after ${timeoutMs}ms`
          : err instanceof Error
          ? err.message
          : "Network request failed",
      };

      if (attempt < maxRetries) {
        await sleepFn(computeBackoffMs(attempt, baseDelayMs, null, randomFn));
        continue;
      }
      return lastError;
    } finally {
      clearTimeout(timer);
    }
  }

  return lastError;
}
