"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAuthCallbackUrl } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertCircle, CheckCircle2, Sparkles } from "lucide-react";

const AUTH_TIMEOUT_MS = 15_000;

function mapRegisterError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("already registered") || lower.includes("already exists")) {
    return "An account with this email already exists. Try signing in or resetting your password.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("429")) {
    return "Too many registration attempts. Please wait a moment before trying again.";
  }
  if (lower.includes("timed out")) {
    return "Registration request timed out. Check your connection and try again.";
  }
  if (lower.includes("fetch") || lower.includes("network")) {
    return "Network error while contacting authentication service. Please retry.";
  }
  return message;
}

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const inFlightRef = useRef(false);

  const supabase = useMemo(() => createSupabaseBrowserClient(), []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || loading || oauthLoading || redirecting) return;
    setErrorMsg(null);
    if (!supabase) {
      setErrorMsg(
        "Supabase Auth is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env."
      );
      return;
    }

    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters long.");
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    try {
      const { data, error } = await Promise.race([
        supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: getAuthCallbackUrl("/onboarding"),
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Registration request timed out")), AUTH_TIMEOUT_MS)
        ),
      ]);

      if (error) {
        setErrorMsg(mapRegisterError(error.message));
        return;
      }

      if (data.session) {
        setRedirecting(true);
        router.replace("/onboarding");
        return;
      }

      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setErrorMsg(
          "An account with this email may already exist. Try signing in or resetting your password."
        );
        return;
      }

      setVerificationSent(true);
    } catch (err) {
      setErrorMsg(
        mapRegisterError(err instanceof Error ? err.message : "Unable to create account right now.")
      );
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleGoogleSignup = async () => {
    if (inFlightRef.current || loading || oauthLoading || redirecting) return;
    if (!supabase) {
      setErrorMsg("Supabase Auth is not configured.");
      return;
    }
    inFlightRef.current = true;
    setOauthLoading(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: getAuthCallbackUrl("/onboarding"),
        },
      });
      if (error) {
        setErrorMsg(mapRegisterError(error.message));
        setOauthLoading(false);
        inFlightRef.current = false;
      }
    } catch (err) {
      setErrorMsg(mapRegisterError(err instanceof Error ? err.message : "Google sign-up failed."));
      setOauthLoading(false);
      inFlightRef.current = false;
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <Link href="/" className="mx-auto mb-3 flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-lg">ApplyX AI</span>
          </Link>
          <CardTitle className="text-2xl">Create your ApplyX AI account</CardTitle>
          <CardDescription>Start building your verified profile and tailored applications</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {verificationSent ? (
            <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
              <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
                <span>Check your email to verify your account</span>
              </div>
              <p className="text-xs text-muted-foreground">
                We sent a verification link to <strong>{email}</strong>. Click the link to verify
                your email and begin guided onboarding.
              </p>
              <Button variant="outline" className="w-full" asChild>
                <Link href="/login">Return to Sign In</Link>
              </Button>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleRegister} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input
                    id="fullName"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Morgan"
                  />
                </div>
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
                  <Label htmlFor="password">Password (min 8 characters)</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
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
                  {redirecting
                    ? "Redirecting..."
                    : loading
                    ? "Creating account..."
                    : "Create Account"}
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
                onClick={handleGoogleSignup}
              >
                {oauthLoading ? "Connecting to Google..." : "Sign up with Google"}
              </Button>
            </>
          )}

          <p className="text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
