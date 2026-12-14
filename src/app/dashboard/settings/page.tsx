"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { Download, Trash2 } from "lucide-react";

export default function SettingsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [services, setServices] = useState<Record<string, unknown> | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setServices(d.services ?? null))
      .catch(() => {});
  }, []);

  const handleDeleteAccount = async () => {
    const confirmed = window.confirm(
      "Are you sure you want to permanently delete your ApplyX AI account and all resumes, applications, and profile data? This cannot be undone."
    );
    if (!confirmed) return;

    setDeleting(true);
    const res = await fetch("/api/profile", { method: "DELETE" });
    setDeleting(false);

    if (res.ok) {
      toast({ title: "Account deleted", variant: "success" });
      router.push("/");
      router.refresh();
    } else {
      toast({ title: "Account deletion failed", variant: "error" });
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Privacy</h1>
        <p className="text-sm text-muted-foreground">
          Manage your data portability, account deletion, and service status.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Platform Integration Status</CardTitle>
          <CardDescription>Live server-side configuration health</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {services ? (
            Object.entries(services).map(([k, v]) => {
              const displayValue =
                typeof v === "object" && v !== null
                  ? Object.entries(v as Record<string, boolean>)
                      .filter(([, enabled]) => enabled)
                      .map(([name]) => name)
                      .join(", ") || "none configured"
                  : String(v);
              const isOk =
                displayValue === "connected" ||
                displayValue === "configured" ||
                (typeof v === "object" && v !== null && displayValue !== "none configured");
              return (
                <div
                  key={k}
                  className="flex items-center justify-between rounded-lg border p-3 text-sm"
                >
                  <span className="capitalize">{k}</span>
                  <Badge variant={isOk ? "success" : "outline"}>{displayValue}</Badge>
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground">Checking service status...</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>AI Provider Health &amp; Privacy Consent</CardTitle>
          <CardDescription>
            Verify live AI provider connectivity (Gemini default, Groq backup, optional OpenAI)
            and control whether PII-redacted career data may be sent externally.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AiConsentBanner />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data Export</CardTitle>
          <CardDescription>
            Download a complete JSON archive of your profile, resumes metadata, applications, and
            interview sessions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <a href="/api/profile/export" download>
              <Download className="h-4 w-4" /> Export My Data (JSON)
            </a>
          </Button>
        </CardContent>
      </Card>

      <Card className="border-red-500/40">
        <CardHeader>
          <CardTitle className="text-red-600 dark:text-red-400">Danger Zone</CardTitle>
          <CardDescription>
            Permanently delete your account, private resume files, and all application history.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" disabled={deleting} onClick={handleDeleteAccount}>
            <Trash2 className="h-4 w-4" /> {deleting ? "Deleting..." : "Delete My Account"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
