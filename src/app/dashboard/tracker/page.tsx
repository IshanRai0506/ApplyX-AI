"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { formatDateShort, isSafeHttpUrl } from "@/lib/utils";
import { ExternalLink, Plus, Trash2 } from "lucide-react";

interface AppRecord {
  id: string;
  company: string;
  jobTitle: string;
  status: string;
  applicationUrl: string | null;
  userConfirmed: boolean;
  submittedAt: string | null;
  updatedAt: string;
}

interface Analytics {
  total: number;
  thisWeek: number;
  submitted: number;
  interviews: number;
  offers: number;
  rejections: number;
  interviewRate: number;
  offerRate: number;
}

const STATUS_OPTIONS = [
  "DISCOVERED",
  "SAVED",
  "INTERESTED",
  "PREPARING",
  "READY_TO_APPLY",
  "AWAITING_SUBMISSION",
  "SUBMITTED",
  "ASSESSMENT",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
];

export default function TrackerPage() {
  const { toast } = useToast();
  const [apps, setApps] = useState<AppRecord[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [q, setQ] = useState("");

  // Create form
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [applicationUrl, setApplicationUrl] = useState("");

  const loadApps = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (q.trim()) params.set("q", q.trim());

    const res = await fetch(`/api/applications?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setApps(data.applications ?? []);
      setAnalytics(data.analytics ?? null);
    }
  }, [statusFilter, q]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company, jobTitle, applicationUrl: applicationUrl || null }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Could not add application", description: data.error, variant: "error" });
      return;
    }
    toast({ title: "Application added", variant: "success" });
    setCompany("");
    setJobTitle("");
    setApplicationUrl("");
    await loadApps();
  };

  const handleStatusChange = async (app: AppRecord, nextStatus: string) => {
    if (nextStatus === "SUBMITTED" && !app.userConfirmed) {
      const ok = window.confirm(
        "Confirm that you have actually submitted this application externally?"
      );
      if (!ok) return;
      const res = await fetch(`/api/applications/${app.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      if (res.ok) {
        toast({ title: "Marked as Submitted", variant: "success" });
        await loadApps();
      }
      return;
    }

    const res = await fetch(`/api/applications/${app.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Status update blocked", description: data.error, variant: "error" });
      return;
    }
    toast({ title: `Updated to ${nextStatus}`, variant: "success" });
    await loadApps();
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/applications/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast({ title: "Application deleted", variant: "success" });
      await loadApps();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Application Tracker</h1>
        <p className="text-sm text-muted-foreground">
          Track every application from Saved to Offer with real database analytics.
        </p>
      </div>

      {analytics && (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total", val: analytics.total },
            { label: "This Week", val: analytics.thisWeek },
            { label: "Submitted", val: analytics.submitted },
            { label: "Interviews", val: analytics.interviews },
            { label: "Offers", val: analytics.offers },
            { label: "Interview Rate", val: `${analytics.interviewRate}%` },
          ].map((k) => (
            <Card key={k.label}>
              <CardHeader className="pb-1">
                <CardDescription>{k.label}</CardDescription>
                <CardTitle className="text-2xl">{k.val}</CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Log New Application</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-4">
            <Input
              required
              placeholder="Company"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
            <Input
              required
              placeholder="Job Title"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
            />
            <Input
              placeholder="Application URL (optional)"
              value={applicationUrl}
              onChange={(e) => setApplicationUrl(e.target.value)}
            />
            <Button type="submit">
              <Plus className="h-4 w-4" /> Add Application
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <Input
              placeholder="Search company or job title..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: "ALL", label: "All Statuses" },
                ...STATUS_OPTIONS.map((s) => ({ value: s, label: s })),
              ]}
            />
            <Button variant="outline" onClick={loadApps}>
              Search
            </Button>
          </div>

          {apps.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No applications match your filter.
            </p>
          ) : (
            <div className="space-y-3">
              {apps.map((app) => (
                <div
                  key={app.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">{app.jobTitle}</p>
                      <Badge variant="outline">{app.company}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Updated {formatDateShort(app.updatedAt)}
                      {app.submittedAt ? ` • Submitted ${formatDateShort(app.submittedAt)}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      className="w-44"
                      value={app.status}
                      onChange={(e) => handleStatusChange(app, e.target.value)}
                      options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
                    />
                    {isSafeHttpUrl(app.applicationUrl) && app.applicationUrl && (
                      <Button size="icon" variant="ghost" asChild aria-label="Open job link">
                        <a href={app.applicationUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Delete application"
                      onClick={() => handleDelete(app.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
