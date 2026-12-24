import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
  DIRECT_URL: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.1-flash-lite-preview"),
  AI_PROVIDER: z.enum(["gemini"]).default("gemini"),
  AI_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(1).max(10000).default(50),
  AI_DAILY_TOKEN_LIMIT: z.coerce.number().int().min(1000).max(5000000).default(100000),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  CRON_SECRET: z.string().min(1).optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
});

export function isConfiguredSecret(val: string | undefined | null): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return (
    !lower.startsWith("sk-your-") &&
    !lower.startsWith("your-") &&
    !lower.includes("placeholder") &&
    !lower.includes("changeme")
  );
}

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = serverEnvSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL || undefined,
    DIRECT_URL: process.env.DIRECT_URL || undefined,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite-preview",
    AI_PROVIDER: "gemini",
    AI_DAILY_REQUEST_LIMIT: process.env.AI_DAILY_REQUEST_LIMIT || 50,
    AI_DAILY_TOKEN_LIMIT: process.env.AI_DAILY_TOKEN_LIMIT || 100000,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL || undefined,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN || undefined,
    CRON_SECRET: process.env.CRON_SECRET || undefined,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  });

  if (!parsed.success) {
    // Preserve valid variables even if an unrelated optional URL/number is malformed
    const safeUrl = (val: string | undefined) => {
      if (!val) return undefined;
      return z.string().url().safeParse(val).success ? val : undefined;
    };
    cachedEnv = {
      DATABASE_URL: process.env.DATABASE_URL || undefined,
      DIRECT_URL: process.env.DIRECT_URL || undefined,
      NEXT_PUBLIC_SUPABASE_URL: safeUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || undefined,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
      GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite-preview",
      AI_PROVIDER: "gemini",
      AI_DAILY_REQUEST_LIMIT: 50,
      AI_DAILY_TOKEN_LIMIT: 100000,
      UPSTASH_REDIS_REST_URL: safeUrl(process.env.UPSTASH_REDIS_REST_URL),
      UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN || undefined,
      CRON_SECRET: process.env.CRON_SECRET || undefined,
      NEXT_PUBLIC_APP_URL: safeUrl(process.env.NEXT_PUBLIC_APP_URL) ?? "http://localhost:3000",
    };
    return cachedEnv;
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getIntegrationStatus() {
  const env = getEnv();
  const geminiConfigured = isConfiguredSecret(env.GEMINI_API_KEY);
  return {
    database: Boolean(env.DATABASE_URL),
    supabaseAuth: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    supabaseAdmin: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && isConfiguredSecret(env.SUPABASE_SERVICE_ROLE_KEY)),
    aiConfigured: geminiConfigured,
    aiProviders: {
      gemini: geminiConfigured,
    },
    upstashRateLimit: Boolean(env.UPSTASH_REDIS_REST_URL && isConfiguredSecret(env.UPSTASH_REDIS_REST_TOKEN)),
    cron: isConfiguredSecret(env.CRON_SECRET),
  };
}
