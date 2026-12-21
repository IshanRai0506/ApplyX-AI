"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";
import { useToast } from "@/components/ui/toast";
import { formatDateShort, isSafeHttpUrl } from "@/lib/utils";
import { AlertCircle, Briefcase, ExternalLink, Eye, LayoutGrid, List, Loader2, Plus, Trash2 } from "lucide-react";
import { ApplicationDetailDrawer } from "@/components/tracker/application-detail-drawer";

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
  const searchParams = useSearchParams();
  const [apps, setApps] = useState<AppRecord[]>([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [q, setQ] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "kanban">("list");
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmSubmitId, setConfirmSubmitId] = useState<string | null>(null);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);

  useEffect(() => {
    const paramId = searchParams.get("applicationId");
    if (paramId && /^[0-9a-f-]{36}$/i.test(paramId)) {
      setSelectedAppId(paramId);
    }
  }, [searchParams]);

  // Create form
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [applicationUrl, setApplicationUrl] = useState("");

  const loadApps = useCallback(async () => {
    setLoadingApps(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (q.trim()) params.set("q", q.trim());

      const res = await fetch(`/api/applications?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setApps(data.applications ?? []);
        setAnalytics(data.analytics ?? null);
      } else {
        setLoadError("Could not load applications. Please try again.");
      }
    } catch {
      setLoadError("Network error while loading applications.");
    } finally {
      setLoadingApps(false);
    }
  }, [statusFilter, q]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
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
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmSubmitted = async () => {
    if (!confirmSubmitId || confirmingSubmit) return;
    setConfirmingSubmit(true);
    try {
      const res = await fetch(`/api/applications/${confirmSubmitId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      if (res.ok) {
        toast({ title: "Marked as Submitted", variant: "success" });
        setConfirmSubmitId(null);
        await loadApps();
      } else {
        toast({ title: "Could not confirm submission", variant: "error" });
      }
    } finally {
      setConfirmingSubmit(false);
    }
  };

  const handleStatusChange = async (
    app: { id: string; userConfirmed: boolean },
    nextStatus: string
  ) => {
    if (nextStatus === "SUBMITTED" && !app.userConfirmed) {
      setConfirmSubmitId(app.id);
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
    if (deletingId === id) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/applications/${id}`, { method: "DELETE" });
      if (res.ok) {
        if (selectedAppId === id) setSelectedAppId(null);
        toast({ title: "Application deleted", variant: "success" });
        await loadApps();
      } else {
        toast({ title: "Could not delete application", variant: "error" });
      }
    } finally {
      setDeletingId(null);
    }
  };

  const KANBAN_COLUMNS = [
    { key: "prep", title: "Saved & Preparing", statuses: ["DISCOVERED", "SAVED", "INTERESTED", "PREPARING"] },
    { key: "ready", title: "Ready / Redirected", statuses: ["READY_TO_APPLY", "AWAITING_SUBMISSION"] },
    { key: "submitted", title: "Submitted", statuses: ["SUBMITTED"] },
    { key: "interview", title: "Assessment & Interview", statuses: ["ASSESSMENT", "INTERVIEW"] },
    { key: "outcome", title: "Offer / Closed", statuses: ["OFFER", "REJECTED", "WITHDRAWN"] },
  ];

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="Application Tracker"
        description="Track every application from Saved to Offer with real database analytics."
        actions={
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5 shadow-xs">
            <Button
              type="button"
              size="sm"
              variant={viewMode === "list" ? "secondary" : "ghost"}
              onClick={() => setViewMode("list")}
              aria-label="List view"
              aria-pressed={viewMode === "list"}
            >
              <List className="h-4 w-4" /> List
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === "kanban" ? "secondary" : "ghost"}
              onClick={() => setViewMode("kanban")}
              aria-label="Kanban board view"
              aria-pressed={viewMode === "kanban"}
            >
              <LayoutGrid className="h-4 w-4" /> Board
            </Button>
          </div>
        }
      />
      </PageEnter>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-sm text-red-700 dark:text-red-300"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {loadError}
          </span>
          <Button size="sm" variant="outline" onClick={loadApps}>
            Retry
          </Button>
        </div>
      )}

      {analytics && (
        <StaggerGroup className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total", val: analytics.total },
            { label: "This Week", val: analytics.thisWeek },
            { label: "Submitted", val: analytics.submitted },
            { label: "Interviews", val: analytics.interviews },
            { label: "Offers", val: analytics.offers },
            { label: "Interview Rate", val: `${analytics.interviewRate}%` },
          ].map((k) => (
            <Card key={k.label} data-motion-item className="transition-colors hover:border-primary/30">
              <CardHeader className="pb-3">
                <CardDescription>{k.label}</CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">{k.val}</CardTitle>
              </CardHeader>
            </Card>
          ))}
        </StaggerGroup>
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
            <Button type="submit" disabled={creating} aria-busy={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {creating ? "Adding..." : "Add Application"}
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

          {loadingApps && apps.length === 0 ? (
            <div className="space-y-3" data-testid="tracker-loading">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : apps.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="h-5 w-5" />}
              title="No applications match your filter"
              description="Log an application above or use One-Click Apply from Job Discovery to track your progress."
              action={
                (q.trim() !== "" || statusFilter !== "ALL") ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQ("");
                      setStatusFilter("ALL");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : viewMode === "kanban" ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {KANBAN_COLUMNS.map((col) => {
                const colApps = apps.filter((a) => col.statuses.includes(a.status));
                return (
                  <div
                    key={col.key}
                    className="flex flex-col rounded-xl border border-border bg-muted/30 p-3"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">{col.title}</span>
                      <Badge variant="outline">{colApps.length}</Badge>
                    </div>
                    <div className="space-y-2.5">
                      {colApps.length === 0 ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">Empty</p>
                      ) : (
                        colApps.map((app) => (
                          <div
                            key={app.id}
                            className="space-y-2 rounded-lg border border-border bg-card p-3 shadow-xs"
                          >
                            <div className="min-w-0">
                              <button
                                type="button"
                                className="w-full text-left hover:text-primary focus-visible:outline-none focus-visible:underline"
                                onClick={() => setSelectedAppId(app.id)}
                              >
                                <p className="truncate text-sm font-medium">{app.jobTitle}</p>
                                <p className="truncate text-xs text-muted-foreground">{app.company}</p>
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-1.5">
                              <Badge variant="outline" className="text-[10px]">
                                {app.status.replace(/_/g, " ")}
                              </Badge>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-1.5 text-[11px]"
                                  onClick={() => setSelectedAppId(app.id)}
                                >
                                  Details
                                </Button>
                                {isSafeHttpUrl(app.applicationUrl) && app.applicationUrl && (
                                  <a
                                    href={app.applicationUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-muted-foreground hover:text-foreground"
                                    aria-label="Open job link"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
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
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedAppId(app.id)}
                      aria-label={`View details for ${app.jobTitle}`}
                    >
                      <Eye className="h-3.5 w-3.5" /> Details
                    </Button>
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
                      disabled={deletingId === app.id}
                      onClick={() => handleDelete(app.id)}
                    >
                      {deletingId === app.id ? (
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                      ) : (
                        <Trash2 className="h-4 w-4 text-destructive" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(confirmSubmitId)} onOpenChange={(open) => !open && !confirmingSubmit && setConfirmSubmitId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm external submission</DialogTitle>
            <DialogDescription>
              Only mark this application as Submitted after you have actually completed and sent it
              on the employer&apos;s official application page.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              disabled={confirmingSubmit}
              onClick={() => setConfirmSubmitId(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={confirmingSubmit}
              aria-busy={confirmingSubmit}
              onClick={handleConfirmSubmitted}
            >
              {confirmingSubmit ? "Confirming..." : "Yes, I Submitted It"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ApplicationDetailDrawer
        applicationId={selectedAppId}
        open={Boolean(selectedAppId)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedAppId(null);
        }}
        statusOptions={STATUS_OPTIONS}
        onStatusChange={handleStatusChange}
        onUpdated={loadApps}
      />
    </div>
  );
}
