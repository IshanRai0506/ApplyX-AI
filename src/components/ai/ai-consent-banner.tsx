"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDateShort } from "@/lib/utils";
import { Activity, CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";

interface ConsentStateResponse {
  granted: boolean;
  declined: boolean;
  policyVersion: string;
  updatedAt: string | null;
  needsPrompt: boolean;
}

export function AiConsentBanner({
  onConsentChange,
  showSettingsLink = true,
}: {
  onConsentChange?: (granted: boolean) => void;
  showSettingsLink?: boolean;
}) {
  const [state, setState] = useState<ConsentStateResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [healthText, setHealthText] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState<boolean>(false);

  useEffect(() => {
    fetch("/api/ai/consent")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setState(d);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const submitDecision = async (decision: "ACCEPT" | "DECLINE" | "REVOKE") => {
    setSaving(true);
    try {
      const res = await fetch("/api/ai/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (res.ok) {
        const nextState = (await res.json()) as ConsentStateResponse;
        setState(nextState);
        onConsentChange?.(nextState.granted);
      }
    } finally {
      setSaving(false);
    }
  };

  const runHealthCheck = async () => {
    setCheckingHealth(true);
    setHealthText(null);
    try {
      const res = await fetch("/api/ai/health");
      const data = await res.json();
      if (data.ok) {
        setHealthText(
          `Connected: ${data.provider} (${data.model}) in ${data.latencyMs}ms`
        );
      } else {
        setHealthText(
          `Unavailable (${data.errorCategory ?? "ERROR"}): ${
            data.error ?? "Check provider configuration."
          }`
        );
      }
    } catch {
      setHealthText("Network error while checking AI provider health.");
    } finally {
      setCheckingHealth(false);
    }
  };

  if (loading || !state) return null;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-xs">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {state.granted ? (
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-amber-600" />
            )}
            <span className="font-semibold text-foreground">
              External AI Processing Consent (Policy v{state.policyVersion})
            </span>
            <Badge variant={state.granted ? "success" : state.declined ? "warning" : "outline"}>
              {state.granted ? "Accepted" : state.declined ? "Declined (Local Only)" : "Action Required"}
            </Badge>
            {state.updatedAt && (
              <span className="text-muted-foreground">
                Updated {formatDateShort(state.updatedAt)}
              </span>
            )}
          </div>
          <p className="leading-relaxed text-muted-foreground">
            <strong>What is sent:</strong> Only PII-redacted career details (skills, job titles,
            experience highlights, project technologies, and job descriptions). Your name, email,
            phone number, and personal links are stripped before leaving the server.{" "}
            <strong>Why &amp; how:</strong> To generate tailored interview prep, resumes, cover
            letters, and answers via <strong>Google Gemini</strong> (external provider; Google
            Gemini API data policies apply). You may decline or revoke consent anytime to use local
            deterministic templates instead.
          </p>
          {healthText && <p className="font-medium text-foreground">{healthText}</p>}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {state.needsPrompt ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => submitDecision("ACCEPT")}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Accept
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => submitDecision("DECLINE")}
              >
                Decline (Local Only)
              </Button>
            </>
          ) : state.granted ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => submitDecision("REVOKE")}
            >
              Revoke Consent
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => submitDecision("ACCEPT")}
            >
              Accept External AI
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={checkingHealth}
            onClick={runHealthCheck}
          >
            <Activity className="h-3.5 w-3.5" />
            {checkingHealth ? "Checking..." : "Test AI Provider"}
          </Button>
          {showSettingsLink && (
            <Button type="button" size="sm" variant="ghost" asChild>
              <Link href="/dashboard/settings">Consent Settings</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
