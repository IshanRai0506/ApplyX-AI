import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { withUserDb } from "@/lib/prisma";

export interface AuthenticatedUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

export async function getOptionalUser(): Promise<AuthenticatedUser | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    emailVerified: Boolean(user.email_confirmed_at),
  };
}

export async function requirePageUser(): Promise<AuthenticatedUser> {
  const user = await getOptionalUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export async function requireApiUser(): Promise<
  { user: AuthenticatedUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const user = await getOptionalUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required. Please sign in to continue." },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function ensureUserProfile(user: AuthenticatedUser) {
  return withUserDb(user.id, async (tx) => {
    const existing = await tx.profile.findUnique({
      where: { userId: user.id },
    });
    if (existing) return existing;

    return tx.profile.create({
      data: {
        userId: user.id,
        email: user.email,
      },
    });
  });
}
