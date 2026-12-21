"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { useToast } from "@/components/ui/toast";
import {
  INDIA_CITIES,
  JOB_CATEGORIES,
  SUPPORTED_COUNTRIES,
  type ExperienceBucket,
  type RemoteScope,
} from "@/lib/jobs/location-and-category";
import {
  areJobsFilterStatesEqual,
  buildJobsApiParams,
  parseJobsFilterParams,
  REMOTE_SCOPE_OPTIONS,
  serializeJobsFilterParams,
  type JobsEmploymentType,
  type JobsFilterState,
  type JobsFreshness,
  type JobsSort,
  type JobsWorkMode,
} from "@/lib/jobs/filter-params";
import { formatDateShort, isSafeHttpUrl } from "@/lib/utils";
import {
  AlertCircle,
  Bookmark,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Target,
  X,
  Zap,
} from "lucide-react";

interface JobItem {
  id: string;
  title: string;
  company: string;
  country: string | null;
  location: string | null;
  workMode: string | null;
  employmentType: string;
  experienceLevel: string | null;
  salaryRange: string | null;
  description: string;
  applicationUrl: string | null;
  source: string;
  postedAt?: string | null;
  lastVerifiedAt?: string | null;
  ageCategory?: "RECENT_7D" | "RECENT_14D" | "OLDER" | "UNKNOWN";
  remoteScope?: "WORLDWIDE" | "INDIA_REMOTE" | "COUNTRY_RESTRICTED" | "REMOTE_UNKNOWN" | "ONSITE_OR_HYBRID";
  category?: string;
  skills: string[];
  isSaved: boolean;
  matchScore: number | null;
}

function formatRemoteScopeLabel(scope?: JobItem["remoteScope"]): string | null {
  if (scope === "WORLDWIDE") return "Remote Worldwide";
  if (scope === "INDIA_REMOTE") return "Remote (India)";
  if (scope === "COUNTRY_RESTRICTED") return "Remote (Country Restricted)";
  if (scope === "REMOTE_UNKNOWN") return "Remote (Eligibility Unspecified)";
  return null;
}

function getExternalLinkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    if (!path || path === "/careers" || path === "/jobs") {
      return "Open Company Careers Page";
    }
    return "View Official Application";
  } catch {
    return "View Official Application";
  }
}

interface DiscoveryStatus {
  latestRun: {
    status: string;
    jobsFound: number;
    newJobs: number;
    matchesCreated: number;
    finishedAt: string | null;
  } | null;
  nextScheduledRun: string;
  publicJobsCount: number;
}

export default function JobsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-16 w-full" />
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        </div>
      }
    >
      <JobsPageContent />
    </Suspense>
  );
}

function JobsPageContent() {
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();

  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<DiscoveryStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [savingJobId, setSavingJobId] = useState<string | null>(null);
  const [matchingJobId, setMatchingJobId] = useState<string | null>(null);

  const [filters, setFilters] = useState<JobsFilterState>(() =>
    parseJobsFilterParams(searchParams)
  );
  const {
    q,
    country,
    city,
    category,
    experienceBucket,
    remoteScope,
    workMode,
    employmentType,
    freshness,
    techOnly,
    savedOnly,
    sort,
    page,
  } = filters;

  const [totalJobs, setTotalJobs] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isCandidateWindowLimited, setIsCandidateWindowLimited] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [selectedJob, setSelectedJob] = useState<JobItem | null>(null);
  const discoveryAbortRef = useRef<AbortController | null>(null);
  const jobsAbortRef = useRef<AbortController | null>(null);
  const jobsRequestSeqRef = useRef(0);
  const filtersRef = useRef<JobsFilterState>(filters);
  const lastPushedQueryRef = useRef<string | null>(null);
  const skipNextUrlSyncRef = useRef(false);

  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const updateFilters = useCallback(
    (patch: Partial<JobsFilterState>, resetPage = true) => {
      setFilters((prev) => ({
        ...prev,
        ...patch,
        page: resetPage ? 1 : patch.page ?? prev.page,
      }));
    },
    []
  );

  // Browser back/forward or external deep link -> React filter state
  useEffect(() => {
    if (lastPushedQueryRef.current === searchParamsKey) {
      return;
    }
    const parsed = parseJobsFilterParams(new URLSearchParams(searchParamsKey));
    lastPushedQueryRef.current = searchParamsKey;
    if (!areJobsFilterStatesEqual(parsed, filtersRef.current)) {
      skipNextUrlSyncRef.current = true;
      setFilters(parsed);
    }
  }, [searchParamsKey]);

  // React filter state -> URL (omitting defaults and preserving unrelated params)
  useEffect(() => {
    if (skipNextUrlSyncRef.current) {
      skipNextUrlSyncRef.current = false;
      return;
    }
    const nextParams = serializeJobsFilterParams(
      filters,
      new URLSearchParams(searchParamsKey)
    );
    const nextKey = nextParams.toString();
    if (nextKey !== searchParamsKey) {
      lastPushedQueryRef.current = nextKey;
      router.replace(nextKey ? `${pathname}?${nextKey}` : pathname, {
        scroll: false,
      });
    }
  }, [filters, pathname, router, searchParamsKey]);

  const [newTitle, setNewTitle] = useState("");
  const [newCompany, setNewCompany] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newSkills, setNewSkills] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const loadJobs = useCallback(async () => {
    jobsAbortRef.current?.abort();
    const controller = new AbortController();
    jobsAbortRef.current = controller;
    const reqSeq = ++jobsRequestSeqRef.current;

    setLoadingJobs(true);
    setJobsError(null);
    try {
      const params = buildJobsApiParams(filters);

      const [jobsRes, statusRes] = await Promise.all([
        fetch(`/api/jobs?${params.toString()}`, { signal: controller.signal }),
        fetch("/api/discovery/status", { signal: controller.signal }),
      ]);

      if (controller.signal.aborted || reqSeq !== jobsRequestSeqRef.current) {
        return;
      }

      if (jobsRes.ok) {
        const data = await jobsRes.json();
        if (controller.signal.aborted || reqSeq !== jobsRequestSeqRef.current) return;
        const rawJobs: JobItem[] = data.jobs ?? [];
        setJobs(filters.savedOnly ? rawJobs.filter((j) => j.isSaved) : rawJobs);
        setTotalJobs(data.pagination?.total ?? rawJobs.length);
        setTotalPages(data.pagination?.totalPages ?? 1);
        setIsCandidateWindowLimited(Boolean(data.pagination?.isCandidateWindowLimited));
      } else {
        setJobsError("Could not load jobs right now. Please try again.");
      }
      if (statusRes.ok) {
        const sData = await statusRes.json();
        if (controller.signal.aborted || reqSeq !== jobsRequestSeqRef.current) return;
        setDiscovery(sData);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (reqSeq === jobsRequestSeqRef.current) {
        setJobsError("Network error while loading jobs. Check your connection and retry.");
      }
    } finally {
      if (reqSeq === jobsRequestSeqRef.current) {
        setLoadingJobs(false);
      }
      if (jobsAbortRef.current === controller) {
        jobsAbortRef.current = null;
      }
    }
  }, [filters]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    return () => {
      jobsAbortRef.current?.abort();
      discoveryAbortRef.current?.abort();
    };
  }, []);

  const handleRefreshDiscovery = async () => {
    if (refreshing || discoveryAbortRef.current) return;
    const controller = new AbortController();
    discoveryAbortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 45_000);

    setRefreshing(true);
    try {
      const res = await fetch("/api/discovery/refresh", {
        method: "POST",
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Discovery refresh failed", description: data.error, variant: "error" });
        return;
      }
      toast({
        title: "Worldwide discovery complete",
        description: `Found ${data.summary.jobsFound} jobs (${data.summary.newJobs} new) across ${data.summary.sourcesQueried} sources.`,
        variant: "success",
      });
      await loadJobs();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        toast({
          title: "Discovery cancelled or timed out",
          description:
            "The server-side refresh may continue in the background. Showing the latest saved jobs.",
          variant: "default",
        });
      } else {
        toast({
          title: "Discovery refresh failed",
          description: "Unable to reach discovery service right now.",
          variant: "error",
        });
      }
    } finally {
      clearTimeout(timeoutId);
      if (discoveryAbortRef.current === controller) {
        discoveryAbortRef.current = null;
        setRefreshing(false);
      }
    }
  };

  const handleCancelDiscovery = () => {
    discoveryAbortRef.current?.abort();
  };

  const handleAddJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newTitle,
        company: newCompany,
        location: newLocation || null,
        applicationUrl: newUrl || null,
        skills: newSkills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        description: newDesc,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: "Could not add job", description: data.error, variant: "error" });
      return;
    }
    toast({ title: "Job saved to your discovery feed", variant: "success" });
    setShowAdd(false);
    setNewTitle("");
    setNewCompany("");
    setNewLocation("");
    setNewUrl("");
    setNewSkills("");
    setNewDesc("");
    await loadJobs();
  };

  const toggleSave = async (job: JobItem) => {
    if (savingJobId === job.id) return;
    setSavingJobId(job.id);
    try {
      const res = await fetch("/api/jobs/save", {
        method: job.isSaved ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job.id }),
      });
      if (res.ok) {
        toast({
          title: job.isSaved ? "Removed from saved jobs" : "Saved to your shortlist",
          variant: "success",
        });
        await loadJobs();
      } else {
        toast({ title: "Could not update saved job", variant: "error" });
      }
    } finally {
      setSavingJobId(null);
    }
  };

  const runMatch = async (jobId: string) => {
    if (matchingJobId === jobId) return;
    setMatchingJobId(jobId);
    try {
      const res = await fetch("/api/jobs/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      if (res.ok) {
        toast({ title: "Compatibility match calculated!", variant: "success" });
        await loadJobs();
      } else {
        toast({ title: "Could not calculate match", variant: "error" });
      }
    } finally {
      setMatchingJobId(null);
    }
  };

  const hasActiveFilters = Boolean(
    q.trim() ||
      country ||
      city ||
      category ||
      experienceBucket ||
      remoteScope ||
      workMode ||
      employmentType ||
      freshness !== "all" ||
      techOnly ||
      savedOnly
  );

  const clearAllFilters = () => {
    updateFilters({
      q: "",
      country: "",
      city: "",
      category: "",
      experienceBucket: "",
      remoteScope: "",
      workMode: "",
      employmentType: "",
      freshness: "all",
      techOnly: false,
      savedOnly: false,
    });
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title={savedOnly ? "Saved Jobs" : "Worldwide Job Discovery"}
        description={
          savedOnly
            ? "Bookmarked opportunities ready for matching, tailoring, and One-Click Apply."
            : "India-first & worldwide discovery from permitted job boards plus manual job import."
        }
        actions={
          <>
            <Button variant="outline" size="sm" disabled={refreshing} onClick={handleRefreshDiscovery}>
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Discovering..." : "Refresh Jobs"}
            </Button>
            {refreshing && (
              <Button variant="ghost" size="sm" onClick={handleCancelDiscovery}>
                Cancel
              </Button>
            )}
            <Button size="sm" onClick={() => setShowAdd((p) => !p)}>
              <Plus className="h-4 w-4" /> Add / Import Job
            </Button>
          </>
        }
      />
      </PageEnter>

      {jobsError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-sm text-red-700 dark:text-red-300"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {jobsError}
          </span>
          <Button size="sm" variant="outline" onClick={loadJobs}>
            Retry
          </Button>
        </div>
      )}

      {/* Discovery Status Banner */}
      {discovery && (
        <Card className="border-indigo-500/30 bg-indigo-500/5">
          <CardContent className="flex flex-col justify-between gap-3 pt-5 text-xs sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  Active Worldwide Listings: {discovery.publicJobsCount} • Next Daily Run:{" "}
                  {formatDateShort(discovery.nextScheduledRun)} (06:00 UTC)
                </span>
              </div>
              {discovery.latestRun && (
                <p className="text-muted-foreground">
                  Last run ({discovery.latestRun.status}
                  {discovery.latestRun.finishedAt
                    ? ` at ${formatDateShort(discovery.latestRun.finishedAt)}`
                    : ""}
                  ): {discovery.latestRun.jobsFound} found, {discovery.latestRun.newJobs} new,{" "}
                  {discovery.latestRun.matchesCreated} matches updated.
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {discovery.latestRun &&
                (discovery.latestRun.status === "FAILED" ||
                  discovery.latestRun.status === "PARTIAL") && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={refreshing}
                    onClick={handleRefreshDiscovery}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                    {refreshing ? "Discovering..." : "Retry Discovery"}
                  </Button>
                )}
            </div>
          </CardContent>
        </Card>
      )}

      {showAdd && (
        <Card>
          <CardHeader>
            <CardTitle>Add Job Listing</CardTitle>
            <CardDescription>
              Paste details from an official company career page or job board.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddJob} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  required
                  placeholder="Job Title (e.g. Software Engineer)"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
                <Input
                  required
                  placeholder="Company"
                  value={newCompany}
                  onChange={(e) => setNewCompany(e.target.value)}
                />
                <Input
                  placeholder="Location (e.g. Remote)"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                />
                <Input
                  placeholder="Official Application URL (https://...)"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                />
              </div>
              <Input
                placeholder="Key Skills (comma-separated: TypeScript, React, SQL)"
                value={newSkills}
                onChange={(e) => setNewSkills(e.target.value)}
              />
              <Textarea
                required
                minLength={20}
                placeholder="Paste the full job description here..."
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
              <div className="flex gap-2">
                <Button type="submit">Save Job</Button>
                <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-3 pt-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              placeholder="Search title, company, or 'Role at Company'..."
              value={q}
              onChange={(e) => updateFilters({ q: e.target.value })}
            />
            <Select
              value={country}
              onChange={(e) => {
                const nextCountry = e.target.value;
                updateFilters({
                  country: nextCountry,
                  ...(nextCountry !== "India" && nextCountry !== "" ? { city: "" } : {}),
                });
              }}
              options={[
                { value: "", label: "Market: All (India-First)" },
                ...SUPPORTED_COUNTRIES.map((c) => ({ value: c, label: c })),
              ]}
            />
            <Select
              value={city}
              onChange={(e) => updateFilters({ city: e.target.value })}
              options={[
                { value: "", label: "City: All Indian Hubs & Global" },
                ...INDIA_CITIES.map((c) => ({ value: c, label: c })),
              ]}
            />
            <Select
              value={category}
              onChange={(e) => updateFilters({ category: e.target.value })}
              options={[
                { value: "", label: "All Categories" },
                ...JOB_CATEGORIES.map((c) => ({ value: c.id, label: c.label })),
              ]}
            />
            <Select
              value={experienceBucket}
              onChange={(e) =>
                updateFilters({
                  experienceBucket: e.target.value as "" | ExperienceBucket,
                })
              }
              options={[
                { value: "", label: "All Experience Levels" },
                { value: "INTERNSHIP", label: "Internship" },
                { value: "FRESHER", label: "Fresher / Graduate" },
                { value: "0_1", label: "0–1 years" },
                { value: "1_2", label: "1–2 years" },
                { value: "2_3", label: "2–3 years" },
                { value: "3_5", label: "3–5 years" },
                { value: "5_PLUS", label: "5+ years" },
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              aria-label="Remote scope"
              value={remoteScope}
              onChange={(e) =>
                updateFilters({
                  remoteScope: e.target.value as "" | RemoteScope,
                })
              }
              options={[
                { value: "", label: "All Remote Scopes" },
                ...REMOTE_SCOPE_OPTIONS,
              ]}
            />
            <Select
              value={workMode}
              onChange={(e) =>
                updateFilters({ workMode: e.target.value as "" | JobsWorkMode })
              }
              options={[
                { value: "", label: "All Work Modes" },
                { value: "REMOTE", label: "Remote" },
                { value: "HYBRID", label: "Hybrid" },
                { value: "ONSITE", label: "Onsite" },
              ]}
            />
            <Select
              value={employmentType}
              onChange={(e) =>
                updateFilters({
                  employmentType: e.target.value as "" | JobsEmploymentType,
                })
              }
              options={[
                { value: "", label: "All Employment Types" },
                { value: "FULL_TIME", label: "Full-Time" },
                { value: "PART_TIME", label: "Part-Time" },
                { value: "INTERNSHIP", label: "Internship" },
                { value: "GRADUATE", label: "Graduate" },
                { value: "CONTRACT", label: "Contract" },
              ]}
            />
            <Select
              value={freshness}
              onChange={(e) =>
                updateFilters({ freshness: e.target.value as JobsFreshness })
              }
              options={[
                { value: "all", label: "Posted: Any Time" },
                { value: "24h", label: "Last 24 Hours" },
                { value: "3d", label: "Last 3 Days" },
                { value: "7d", label: "Last 7 Days" },
                { value: "14d", label: "Last 14 Days" },
                { value: "30d", label: "Last 30 Days" },
              ]}
            />
            <Select
              value={sort}
              onChange={(e) => updateFilters({ sort: e.target.value as JobsSort })}
              options={[
                { value: "best_match", label: "Sort: Best Match & Recency" },
                { value: "newest", label: "Sort: Latest Jobs" },
                { value: "salary", label: "Sort: Salary" },
                { value: "remote", label: "Sort: Remote First" },
                { value: "closing_soon", label: "Sort: Closing Soon" },
              ]}
            />
            <label className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={techOnly}
                onChange={(e) => updateFilters({ techOnly: e.target.checked })}
              />
              <span>Tech-focused feed</span>
            </label>
            <Button
              type="button"
              variant={savedOnly ? "secondary" : "outline"}
              onClick={() => updateFilters({ savedOnly: !savedOnly })}
            >
              <Bookmark className={`h-4 w-4 ${savedOnly ? "fill-current" : ""}`} />
              {savedOnly ? "Saved Only" : "All Jobs"}
            </Button>
            <Button onClick={loadJobs}>
              <Search className="h-4 w-4" /> Filter Jobs
            </Button>
          </div>
          {hasActiveFilters && (
            <div className="flex items-center justify-between border-t border-border pt-2.5 text-xs">
              <span className="text-muted-foreground">Active filters applied</span>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clearAllFilters}>
                <X className="h-3.5 w-3.5" /> Clear filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {loadingJobs ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <Card key={`skeleton-${idx}`}>
              <CardHeader className="space-y-2">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3.5 w-1/2" />
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-10 w-full" />
                <div className="flex gap-2">
                  <Skeleton className="h-5 w-16 rounded-full" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              </CardContent>
            </Card>
          ))
        ) : jobs.length === 0 ? (
          <div className="md:col-span-2">
            <EmptyState
              icon={<Globe className="h-5 w-5" />}
              title={savedOnly ? "No saved jobs match your filters" : "No jobs found"}
              description={
                savedOnly
                  ? "Bookmark jobs from Worldwide Job Discovery to build your shortlist."
                  : "Try broadening your filters, refreshing worldwide discovery, or adding a job manually."
              }
              action={
                <>
                  {savedOnly && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateFilters({ savedOnly: false })}
                    >
                      Show All Jobs
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={refreshing}
                    onClick={handleRefreshDiscovery}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                    {refreshing ? "Discovering..." : "Refresh Jobs"}
                  </Button>
                  <Button size="sm" onClick={() => setShowAdd(true)}>
                    <Plus className="h-3.5 w-3.5" /> Add Job
                  </Button>
                </>
              }
            />
          </div>
        ) : (
          jobs.map((job) => (
            <Card key={job.id} className="flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => setSelectedJob(job)}
                      className="text-left hover:underline"
                    >
                      <CardTitle>{job.title}</CardTitle>
                    </button>
                    <CardDescription>
                      {job.company}
                      {job.location ? ` • ${job.location}` : ""} • {job.employmentType}
                      {job.experienceLevel ? ` • ${job.experienceLevel}` : ""}
                      {job.salaryRange ? ` • ${job.salaryRange}` : ""} • {job.source} •{" "}
                      {job.postedAt ? `Posted ${formatDateShort(job.postedAt)}` : "Date unknown"}
                      {job.lastVerifiedAt
                        ? ` • Verified ${formatDateShort(job.lastVerifiedAt)}`
                        : ""}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {formatRemoteScopeLabel(job.remoteScope) && (
                      <Badge variant={job.remoteScope === "COUNTRY_RESTRICTED" ? "warning" : "outline"}>
                        {formatRemoteScopeLabel(job.remoteScope)}
                      </Badge>
                    )}
                    {job.ageCategory === "RECENT_7D" && (
                      <Badge variant="success">Recent (≤7d)</Badge>
                    )}
                    {job.ageCategory === "RECENT_14D" && (
                      <Badge variant="default">≤14d</Badge>
                    )}
                    {job.ageCategory === "OLDER" && (
                      <Badge variant="warning">Older listing</Badge>
                    )}
                    {job.matchScore !== null && (
                      <Badge variant={job.matchScore >= 75 ? "success" : "default"}>
                        {job.matchScore}% Match
                      </Badge>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between space-y-3">
                <div className="space-y-3">
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{job.description}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {job.skills.slice(0, 6).map((s) => (
                      <Badge key={s} variant="outline">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button size="sm" asChild>
                    <Link href={`/dashboard/one-click-apply?jobId=${job.id}`}>
                      <Zap className="h-3.5 w-3.5" /> Apply with ApplyX
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setSelectedJob(job)}>
                    View Details
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={matchingJobId === job.id}
                    onClick={() => runMatch(job.id)}
                  >
                    {matchingJobId === job.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Target className="h-3.5 w-3.5" />
                    )}
                    {matchingJobId === job.id ? "Matching..." : "Match"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={savingJobId === job.id}
                    onClick={() => toggleSave(job)}
                  >
                    {savingJobId === job.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Bookmark className={`h-3.5 w-3.5 ${job.isSaved ? "fill-current" : ""}`} />
                    )}
                    {job.isSaved ? "Saved" : "Save"}
                  </Button>
                  {isSafeHttpUrl(job.applicationUrl) && job.applicationUrl ? (
                    <Button size="sm" variant="ghost" asChild>
                      <a href={job.applicationUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" />{" "}
                        {getExternalLinkLabel(job.applicationUrl)}
                      </a>
                    </Button>
                  ) : (
                    <span className="self-center text-xs text-muted-foreground">
                      No direct application URL provided
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {!loadingJobs && (totalJobs > 0 || totalPages > 1) && (
        <div className="flex flex-col gap-2 pt-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>
            Showing {totalJobs} {totalJobs === 1 ? "job" : "jobs"}
            {totalPages > 1 ? ` • Page ${page} of ${totalPages}` : ""}
            {isCandidateWindowLimited
              ? " • Results evaluated within a maximum 150-job candidate window."
              : ""}
          </span>
          {totalPages > 1 && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => updateFilters({ page: Math.max(1, page - 1) }, false)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() =>
                  updateFilters({ page: Math.min(totalPages, page + 1) }, false)
                }
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <Dialog open={Boolean(selectedJob)} onOpenChange={(open) => !open && setSelectedJob(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          {selectedJob && (
            <>
              <DialogHeader>
                <DialogTitle>{selectedJob.title}</DialogTitle>
                <DialogDescription>
                  {selectedJob.company}
                  {selectedJob.location ? ` • ${selectedJob.location}` : ""} •{" "}
                  {selectedJob.workMode ?? "Flexible"} •{" "}
                  {selectedJob.postedAt
                    ? `Posted ${formatDateShort(selectedJob.postedAt)}`
                    : "Date unknown"}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                {selectedJob.salaryRange && (
                  <p className="text-sm font-medium text-foreground">
                    Compensation: {selectedJob.salaryRange}
                  </p>
                )}
                {selectedJob.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedJob.skills.map((skill) => (
                      <Badge key={skill} variant="outline">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                )}
                <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-3 text-xs leading-relaxed text-foreground">
                  {selectedJob.description}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link href={`/dashboard/one-click-apply?jobId=${selectedJob.id}`}>
                      <Zap className="h-4 w-4" /> Prepare One-Click Apply
                    </Link>
                  </Button>
                  {isSafeHttpUrl(selectedJob.applicationUrl) && selectedJob.applicationUrl ? (
                    <Button variant="outline" asChild>
                      <a
                        href={selectedJob.applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="h-4 w-4" />{" "}
                        {getExternalLinkLabel(selectedJob.applicationUrl)}
                      </a>
                    </Button>
                  ) : (
                    <span className="self-center text-xs text-muted-foreground">
                      No direct application URL provided by source.
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
