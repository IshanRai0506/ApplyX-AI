import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  DiscoveryAlreadyRunningError,
  runWorldwideDiscovery,
} from "@/services/discovery/engine";

export const maxDuration = 150;

export async function POST() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimit(`discovery_refresh:${auth.user.id}`, {
    requests: 2,
    windowSeconds: 120,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Discovery refresh rate limit reached. Please wait 2 minutes before refreshing again." },
      { status: 429 }
    );
  }

  try {
    const summary = await runWorldwideDiscovery({
      triggeredBy: "MANUAL",
      targetUserId: auth.user.id,
      maxDurationMs: 75_000,
    });
    return NextResponse.json({ summary });
  } catch (err) {
    if (err instanceof DiscoveryAlreadyRunningError) {
      return NextResponse.json(
        { ok: false, error: "A discovery run is already in progress." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "Worldwide job discovery failed." },
      { status: 500 }
    );
  }
}
