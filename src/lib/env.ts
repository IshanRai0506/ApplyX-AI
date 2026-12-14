import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
  DIRECT_URL: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.string().min(1).default("gpt-4o-mini"),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.1-flash-lite-preview"),
  GROQ_API_KEY: z.string().min(1).optional(),
  GROQ_MODEL: z.string().min(1).default("llama-3.3-70b-versatile"),
  AI_PROVIDER: z.enum(["auto", "gemini", "groq", "openai"]).default("auto"),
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
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || undefined,
    OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-4o-mini",
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite-preview",
    GROQ_API_KEY: process.env.GROQ_API_KEY || undefined,
    GROQ_MODEL: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    AI_PROVIDER: (process.env.AI_PROVIDER as "auto" | "gemini" | "groq" | "openai") || "auto",
    AI_DAILY_REQUEST_LIMIT: process.env.AI_DAILY_REQUEST_LIMIT || 50,
    AI_DAILY_TOKEN_LIMIT: process.env.AI_DAILY_TOKEN_LIMIT || 100000,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL || undefined,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN || undefined,
    CRON_SECRET: process.env.CRON_SECRET || undefined,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  });

  if (!parsed.success) {
    // Return safe defaults during static build if env vars are not yet populated
    cachedEnv = {
      OPENAI_MODEL: "gpt-4o-mini",
      GEMINI_MODEL: "gemini-3.1-flash-lite-preview",
      GROQ_MODEL: "llama-3.3-70b-versatile",
      AI_PROVIDER: "auto",
      AI_DAILY_REQUEST_LIMIT: 50,
      AI_DAILY_TOKEN_LIMIT: 100000,
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    };
    return cachedEnv;
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getIntegrationStatus() {
  const env = getEnv();
  return {
    database: Boolean(env.DATABASE_URL),
    supabaseAuth: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    supabaseAdmin: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && isConfiguredSecret(env.SUPABASE_SERVICE_ROLE_KEY)),
    aiConfigured:
      isConfiguredSecret(env.GEMINI_API_KEY) ||
      isConfiguredSecret(env.GROQ_API_KEY) ||
      isConfiguredSecret(env.OPENAI_API_KEY),
    openai: isConfiguredSecret(env.OPENAI_API_KEY),
    aiProviders: {
      gemini: isConfiguredSecret(env.GEMINI_API_KEY),
      groq: isConfiguredSecret(env.GROQ_API_KEY),
      openai: isConfiguredSecret(env.OPENAI_API_KEY),
    },
    upstashRateLimit: Boolean(env.UPSTASH_REDIS_REST_URL && isConfiguredSecret(env.UPSTASH_REDIS_REST_TOKEN)),
    cron: isConfiguredSecret(env.CRON_SECRET),
  };
}
