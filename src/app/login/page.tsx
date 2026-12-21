"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAuthCallbackUrl } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthShell } from "@/components/auth/auth-shell";
import { useToast } from "@/components/ui/toast";
import { sanitizeRedirectPath } from "@/lib/utils";
import { AlertCircle } from "lucide-react";

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  missing_auth_code: "Verification link was missing an authorization code. Please sign in or request a new link.",
  supabase_unconfigured: "Authentication service is not configured on this server.",
  auth_callback_failed: "Email verification or OAuth sign-in expired or failed. Please try again.",
};

const AUTH_TIMEOUT_MS = 15_000;

function mapLoginError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Invalid email or password. Please check your credentials and try again.";
  }
  if (lower.includes("email not confirmed")) {
    return "Please verify your email address using the link sent to your inbox before signing in.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("429")) {
    return "Too many sign-in attempts. Please wait a moment before trying again.";
  }
  if (lower.includes("timed out")) {
    return "Sign-in request timed out. Check your connection and try again.";
  }
  if (lower.includes("fetch") || lower.includes("network")) {
    return "Network error while contacting authentication service. Please retry.";
  }
  return message;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    const errParam = searchParams.get("error");
    if (errParam) {
      setErrorMsg(AUTH_ERROR_MESSAGES[errParam] ?? "Authentication failed. Please try again.");
    }
  }, [searchParams]);

  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || loading || oauthLoading || redirecting) return;
    setErrorMsg(null);

    if (!supabase) {
      setErrorMsg(
        "Supabase Auth is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env."
      );
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    try {
      const result = await Promise.race([
        supabase.auth.signInWithPassword({ email: email.trim(), password }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Authentication request timed out")), AUTH_TIMEOUT_MS)
        ),
      ]);

      if (result.error) {
        setErrorMsg(mapLoginError(result.error.message));
        return;
      }

      setRedirecting(true);
      toast({ title: "Welcome back!", variant: "success" });
      const nextDest = sanitizeRedirectPath(searchParams.get("next"), "/dashboard");
      router.replace(nextDest);
    } catch (err) {
      setErrorMsg(
        mapLoginError(err instanceof Error ? err.message : "Unable to sign in right now.")
      );
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (inFlightRef.current || loading || oauthLoading || redirecting) return;
    if (!supabase) {
      setErrorMsg("Supabase Auth is not configured.");
      return;
    }
    inFlightRef.current = true;
    setOauthLoading(true);
    setErrorMsg(null);
    try {
      const nextDest = sanitizeRedirectPath(searchParams.get("next"), "/dashboard");
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: getAuthCallbackUrl(nextDest),
        },
      });
      if (error) {
        setErrorMsg(mapLoginError(error.message));
        setOauthLoading(false);
        inFlightRef.current = false;
      }
    } catch (err) {
      setErrorMsg(mapLoginError(err instanceof Error ? err.message : "Google sign-in failed."));
      setOauthLoading(false);
      inFlightRef.current = false;
    }
  };

  return (
    <AuthShell>
      <Card className="w-full shadow-lg">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Sign in to your account</CardTitle>
          <CardDescription>Access your profile, resumes, and One-Click Apply workspace</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!supabase && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Configuration required: add Supabase environment variables to enable live
                authentication.
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link href="/forgot-password" className="text-xs text-primary hover:underline">
                  Forgot password?
                </Link>
              </div>
              <PasswordInput
                id="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={loading || oauthLoading || redirecting}
              aria-busy={loading || redirecting}
            >
              {redirecting ? "Redirecting..." : loading ? "Signing in..." : "Sign In"}
            </Button>
          </form>

          <div className="relative my-2">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">Or continue with</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={loading || oauthLoading || redirecting}
            onClick={handleGoogleLogin}
          >
            {oauthLoading ? "Connecting to Google..." : "Continue with Google"}
          </Button>

          <p className="text-center text-xs text-muted-foreground">
            Don&apos;t have an account?{" "}
            <Link href="/register" className="font-medium text-primary hover:underline">
              Create one free
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <AuthShell>
          <Card className="w-full shadow-lg">
            <CardHeader className="space-y-2 text-center">
              <Skeleton className="mx-auto h-7 w-48" />
              <Skeleton className="mx-auto h-4 w-64" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        </AuthShell>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
