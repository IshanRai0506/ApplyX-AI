import { NextResponse, type NextRequest } from "next/server";
import { getEnv, isConfiguredSecret } from "@/lib/env";
import { runWorldwideDiscovery } from "@/services/discovery/engine";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET || getEnv().CRON_SECRET;
  if (!isConfiguredSecret(cronSecret)) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on this deployment." },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized cron invocation." }, { status: 401 });
  }

  try {
    const summary = await runWorldwideDiscovery({ triggeredBy: "CRON" });
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Scheduled discovery failed." },
      { status: 500 }
    );
  }
}
