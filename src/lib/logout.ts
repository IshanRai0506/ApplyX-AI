export interface LogoutResult {
  ok: boolean;
  error?: string;
}

/**
 * Awaits Supabase sign-out and performs a single navigation only when sign-out succeeds.
 * Prevents false redirects on sign-out errors and avoids router.replace/refresh races.
 */
export async function performSignOut(
  signOutFn: () => Promise<{ error: { message: string } | null }>,
  redirectFn: (url: string) => void
): Promise<LogoutResult> {
  try {
    const { error } = await signOutFn();
    if (error) {
      return { ok: false, error: error.message || "Sign-out failed. Please try again." };
    }
    redirectFn("/login");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unable to sign out right now.",
    };
  }
}
