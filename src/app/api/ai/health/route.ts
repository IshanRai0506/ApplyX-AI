import { NextResponse, type NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getIntegrationStatus } from "@/lib/env";
import {
  AiQuotaLimitError,
  checkAiProviderHealth,
  checkUserDailyAiQuota,
  type AiProvider,
} from "@/services/ai/client";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(request.url);
  const providerParam = url.searchParams.get("provider");
  const provider =
    providerParam === "gemini" || providerParam === "groq" || providerParam === "openai"
      ? (providerParam as AiProvider)
      : undefined;

  const [health, integrations] = await Promise.all([
    checkAiProviderHealth(provider),
    Promise.resolve(getIntegrationStatus()),
  ]);

  let quota: {
    requestsUsed: number;
    tokensUsed: number;
    requestLimit: number;
    tokenLimit: number;
    exceeded: boolean;
  };
  try {
    const q = await checkUserDailyAiQuota(auth.user.id);
    quota = { ...q, exceeded: false };
  } catch (err) {
    quota = {
      requestsUsed: 0,
      tokensUsed: 0,
      requestLimit: 0,
      tokenLimit: 0,
      exceeded: err instanceof AiQuotaLimitError,
    };
  }

  return NextResponse.json(
    {
      ...health,
      configuredProviders: integrations.aiProviders,
      quota,
    },
    { status: health.ok ? 200 : 503 }
  );
}
