import { NextResponse } from "next/server";
import { getIntegrationStatus } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const integrations = getIntegrationStatus();
  let dbHealthy = false;

  if (integrations.database) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }
  }

  return NextResponse.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    services: {
      database: dbHealthy ? "connected" : integrations.database ? "unreachable" : "unconfigured",
      auth: integrations.supabaseAuth ? "configured" : "unconfigured",
      storage: integrations.supabaseAdmin ? "configured" : "unconfigured",
      ai: integrations.aiConfigured ? "configured" : "unconfigured",
      aiProviders: integrations.aiProviders,
      rateLimit: integrations.upstashRateLimit ? "redis" : "memory_fallback",
    },
  });
}
