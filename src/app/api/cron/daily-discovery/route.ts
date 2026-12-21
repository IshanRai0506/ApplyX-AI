import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getEnv, isConfiguredSecret } from "@/lib/env";
import {
  DiscoveryAlreadyRunningError,
  runWorldwideDiscovery,
} from "@/services/discovery/engine";

export const maxDuration = 300;

function safeSecretEquals(actual: string | null, expected: string): boolean {
  if (!actual) return false;
  const actualDigest = createHash("sha256").update(actual).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualDigest, expectedDigest);
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET || getEnv().CRON_SECRET;
  if (!isConfiguredSecret(cronSecret)) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on this deployment." },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization");
  if (!safeSecretEquals(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }

  try {
    const summary = await runWorldwideDiscovery({
      triggeredBy: "CRON",
      maxDurationMs: 240_000,
    });

    if (summary.status === "FAILED") {
      return NextResponse.json(
        { ok: false, error: "Scheduled discovery run failed.", summary },
        { status: 500 }
      );
    }

    if (summary.status === "PARTIAL") {
      // Return 2xx so Vercel Cron does not trigger blind retries into the overlap lock,
      // while explicitly signaling partial completion for monitoring.
      return NextResponse.json({ ok: true, partial: true, summary }, { status: 200 });
    }

    return NextResponse.json({ ok: true, summary }, { status: 200 });
  } catch (err) {
    if (err instanceof DiscoveryAlreadyRunningError) {
      return NextResponse.json(
        { ok: false, error: "A discovery run is already in progress." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { ok: false, error: "Scheduled discovery failed." },
      { status: 500 }
    );
  }
}
