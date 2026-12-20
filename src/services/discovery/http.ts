export type HttpErrorKind =
  | "HTTP_PERMANENT"
  | "HTTP_TRANSIENT"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "CANCELLED"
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
  signal?: AbortSignal;
  deadlineAt?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_BASE_DELAY_MS = 250;
const MAX_RETRY_DELAY_MS = 5_000;

export function isCancellationRequested(
  signal?: AbortSignal,
  deadlineAt?: number
): boolean {
  return Boolean(signal?.aborted) || (deadlineAt !== undefined && Date.now() >= deadlineAt);
}

function defaultSleepWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) {
    return Promise.resolve(!signal?.aborted);
  }
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function sleepBeforeRetry(
  ms: number,
  customSleep: ((delayMs: number) => Promise<void>) | undefined,
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined
): Promise<boolean> {
  if (isCancellationRequested(signal, deadlineAt)) {
    return false;
  }
  if (deadlineAt !== undefined && ms >= deadlineAt - Date.now()) {
    return false;
  }

  if (!customSleep) {
    const completed = await defaultSleepWithSignal(ms, signal);
    return completed && !isCancellationRequested(signal, deadlineAt);
  }

  if (!signal) {
    await customSleep(ms);
    return !isCancellationRequested(signal, deadlineAt);
  }

  let onAbort: (() => void) | undefined;
  try {
    // Promise.race cannot cancel an arbitrary custom sleep implementation whose
    // API accepts no AbortSignal; attach a rejection handler so a rejection
    // after abort cannot become an unhandled promise rejection.
    const sleepPromise = customSleep(ms).then(
      () => true,
      (err) => {
        if (signal.aborted) {
          return false;
        }
        throw err;
      }
    );
    if (signal.aborted) {
      return false;
    }
    const completed = await Promise.race([
      sleepPromise,
      new Promise<boolean>((resolve) => {
        onAbort = () => resolve(false);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    return completed && !isCancellationRequested(signal, deadlineAt);
  } finally {
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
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
  const externalSignal = options.signal;
  const deadlineAt = options.deadlineAt;
  const fetchFn = options.fetchImpl ?? fetch;
  const customSleep = options.sleep;
  const randomFn = options.random ?? Math.random;

  if (isCancellationRequested(externalSignal, deadlineAt)) {
    return {
      ok: false,
      kind: "CANCELLED",
      message: "Request cancelled",
    };
  }

  let lastError: HttpJsonResult<T> = {
    ok: false,
    kind: "NETWORK",
    message: "Request failed",
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (isCancellationRequested(externalSignal, deadlineAt)) {
      return {
        ok: false,
        kind: "CANCELLED",
        message: "Request cancelled",
      };
    }

    const remainingMs =
      deadlineAt !== undefined ? deadlineAt - Date.now() : timeoutMs;
    if (deadlineAt !== undefined && remainingMs <= 0) {
      return {
        ok: false,
        kind: "CANCELLED",
        message: "Request cancelled",
      };
    }

    const effectiveTimeoutMs =
      deadlineAt !== undefined
        ? Math.max(1, Math.min(timeoutMs, remainingMs))
        : timeoutMs;

    const controller = new AbortController();
    let timedOut = false;
    let externallyCancelled = false;

    const onExternalAbort = () => {
      externallyCancelled = true;
      controller.abort();
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        return {
          ok: false,
          kind: "CANCELLED",
          message: "Request cancelled",
        };
      }
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);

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
            if (isCancellationRequested(externalSignal, deadlineAt)) {
              return {
                ok: false,
                kind: "CANCELLED",
                message: "Request cancelled",
              };
            }
            const delayMs = computeBackoffMs(attempt, baseDelayMs, retryAfter, randomFn);
            const shouldContinue = await sleepBeforeRetry(
              delayMs,
              customSleep,
              externalSignal,
              deadlineAt
            );
            if (!shouldContinue) {
              return {
                ok: false,
                kind: "CANCELLED",
                message: "Request cancelled",
              };
            }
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
        if (
          externallyCancelled ||
          externalSignal?.aborted ||
          (deadlineAt !== undefined && Date.now() >= deadlineAt)
        ) {
          return {
            ok: false,
            kind: "CANCELLED",
            message: "Request cancelled",
          };
        }
        // Invalid JSON is not a transient network error - never retry
        return {
          ok: false,
          kind: "INVALID_JSON",
          status: res.status,
          message: "Invalid JSON response",
        };
      }
    } catch (err) {
      if (externallyCancelled || externalSignal?.aborted) {
        return {
          ok: false,
          kind: "CANCELLED",
          message: "Request cancelled",
        };
      }
      if (deadlineAt !== undefined && Date.now() >= deadlineAt) {
        return {
          ok: false,
          kind: "CANCELLED",
          message: "Request cancelled",
        };
      }

      const isAbort =
        timedOut ||
        (err instanceof Error && err.name === "AbortError");
      lastError = {
        ok: false,
        kind: isAbort ? "TIMEOUT" : "NETWORK",
        message: isAbort
          ? `Request timed out after ${effectiveTimeoutMs}ms`
          : err instanceof Error
          ? err.message
          : "Network request failed",
      };

      if (attempt < maxRetries) {
        const delayMs = computeBackoffMs(attempt, baseDelayMs, null, randomFn);
        const shouldContinue = await sleepBeforeRetry(
          delayMs,
          customSleep,
          externalSignal,
          deadlineAt
        );
        if (!shouldContinue) {
          return {
            ok: false,
            kind: "CANCELLED",
            message: "Request cancelled",
          };
        }
        continue;
      }
      return lastError;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  return lastError;
}
