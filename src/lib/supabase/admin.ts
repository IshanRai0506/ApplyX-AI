import { createClient } from "@supabase/supabase-js";
import { getEnv } from "@/lib/env";

/**
 * Strictly server-only Supabase admin client.
 * ONLY used for private storage bucket management and user account deletion.
 * NEVER use this client for ordinary user database operations (use withUserDb + Prisma instead).
 */
export function createSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("Supabase admin client must never be imported in browser code.");
  }

  const env = getEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }

  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
