"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { AlertCircle, Download, Loader2, Trash2 } from "lucide-react";

export default function SettingsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [services, setServices] = useState<Record<string, unknown> | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadHealth = async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await fetch("/api/health");
      if (!res.ok) throw new Error("Health check failed");
      const data = await res.json();
      setServices(data.services ?? null);
    } catch {
      setHealthError("Could not retrieve service health status right now.");
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    loadHealth();
  }, []);

  const handleDeleteAccount = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/profile", { method: "DELETE" });
      if (res.ok) {
        setDeleteDialogOpen(false);
        toast({ title: "Account deleted", variant: "success" });
        router.push("/");
        router.refresh();
      } else {
        const data = await res.json().catch(() => null);
        toast({
          title: "Account deletion failed",
          description: typeof data?.error === "string" ? data.error : "Please try again.",
          variant: "error",
        });
      }
    } catch {
      toast({
        title: "Account deletion failed",
        description: "Network error. Please try again.",
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <PageEnter>
        <PageHeader
          title="Settings & Privacy"
          description="Manage AI consent, data portability, account deletion, and service health."
        />
      </PageEnter>

      <Card>
        <CardHeader>
          <CardTitle>Platform Integration Status</CardTitle>
          <CardDescription>Live server-side configuration health</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {healthLoading ? (
            <>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </>
          ) : healthError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300 sm:col-span-2"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {healthError}
              </span>
              <Button size="sm" variant="outline" onClick={loadHealth}>
                Retry
              </Button>
            </div>
          ) : services ? (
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
                  className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                >
                  <span className="capitalize">{k}</span>
                  <Badge variant={isOk ? "success" : "outline"}>{displayValue}</Badge>
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground sm:col-span-2">
              No service status details available.
            </p>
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
          <Button
            variant="destructive"
            disabled={deleting}
            onClick={() => setDeleteDialogOpen(true)}
          >
            <Trash2 className="h-4 w-4" /> Delete My Account
          </Button>
        </CardContent>
      </Card>

      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteDialogOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-600 dark:text-red-400">
              Delete your ApplyX AI account?
            </DialogTitle>
            <DialogDescription>
              This permanently removes your profile, resumes, applications, cover letters, and
              interview sessions from ApplyX AI. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              aria-busy={deleting}
              onClick={handleDeleteAccount}
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {deleting ? "Deleting..." : "Yes, Delete Permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
