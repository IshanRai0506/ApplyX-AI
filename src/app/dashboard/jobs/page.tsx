"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { formatDateShort, isSafeHttpUrl } from "@/lib/utils";
import {
  Bookmark,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  Search,
  Target,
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
  skills: string[];
  isSaved: boolean;
  matchScore: number | null;
}

interface DiscoveryStatus {
  latestRun: {
    status: string;
    jobsFound: number;
    newJobs: number;
    matchesCreated: number;
    finishedAt: string | null;
    sourceStatuses: Record<string, { status: string; count: number; error?: string }> | null;
  } | null;
  nextScheduledRun: string;
  publicJobsCount: number;
}

export default function JobsPage() {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [q, setQ] = useState("");
  const [workMode, setWorkMode] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [sort, setSort] = useState("best_match");
  const [showAdd, setShowAdd] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newCompany, setNewCompany] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newSkills, setNewSkills] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const loadJobs = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (workMode) params.set("workMode", workMode);
    if (employmentType) params.set("employmentType", employmentType);
    if (sort) params.set("sort", sort);
    params.set("limit", "24");

    const [jobsRes, statusRes] = await Promise.all([
      fetch(`/api/jobs?${params.toString()}`),
      fetch("/api/discovery/status"),
    ]);

    if (jobsRes.ok) {
      const data = await jobsRes.json();
      setJobs(data.jobs ?? []);
    }
    if (statusRes.ok) {
      const sData = await statusRes.json();
      setDiscovery(sData);
    }
  }, [q, workMode, employmentType, sort]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const handleRefreshDiscovery = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/discovery/refresh", { method: "POST" });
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
    } finally {
      setRefreshing(false);
    }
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
    const res = await fetch("/api/jobs/save", {
      method: job.isSaved ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: job.id }),
    });
    if (res.ok) {
      await loadJobs();
    }
  };

  const runMatch = async (jobId: string) => {
    const res = await fetch("/api/jobs/match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    });
    if (res.ok) {
      toast({ title: "Compatibility match calculated!", variant: "success" });
      await loadJobs();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Worldwide Job Discovery</h1>
          <p className="text-sm text-muted-foreground">
            Automated daily discovery from permitted global sources plus manual job import.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={refreshing} onClick={handleRefreshDiscovery}>
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Discovering..." : "Refresh Worldwide Jobs"}
          </Button>
          <Button onClick={() => setShowAdd((p) => !p)}>
            <Plus className="h-4 w-4" /> Add / Import Job
          </Button>
        </div>
      </div>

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
                  Last run ({discovery.latestRun.status}): {discovery.latestRun.jobsFound} found,{" "}
                  {discovery.latestRun.newJobs} new, {discovery.latestRun.matchesCreated} matches
                  updated.
                </p>
              )}
            </div>
            {discovery.latestRun?.sourceStatuses && (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(discovery.latestRun.sourceStatuses).map(([src, st]) => (
                  <Badge key={src} variant={st.status === "OK" ? "success" : "warning"}>
                    {src}: {st.count}
                  </Badge>
                ))}
              </div>
            )}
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
        <CardContent className="pt-5">
          <div className="grid gap-3 sm:grid-cols-5">
            <Input
              placeholder="Search title, company, or keywords..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Select
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value)}
              options={[
                { value: "", label: "All Work Modes" },
                { value: "REMOTE", label: "Remote" },
                { value: "HYBRID", label: "Hybrid" },
                { value: "ONSITE", label: "Onsite" },
              ]}
            />
            <Select
              value={employmentType}
              onChange={(e) => setEmploymentType(e.target.value)}
              options={[
                { value: "", label: "All Employment Types" },
                { value: "FULL_TIME", label: "Full-Time" },
                { value: "INTERNSHIP", label: "Internship" },
                { value: "GRADUATE", label: "Graduate" },
                { value: "CONTRACT", label: "Contract" },
              ]}
            />
            <Select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              options={[
                { value: "best_match", label: "Sort: Best Match" },
                { value: "newest", label: "Sort: Latest Jobs" },
                { value: "salary", label: "Sort: Salary" },
                { value: "remote", label: "Sort: Remote First" },
                { value: "closing_soon", label: "Sort: Closing Soon" },
              ]}
            />
            <Button onClick={loadJobs}>
              <Search className="h-4 w-4" /> Filter Jobs
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {jobs.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              No jobs found yet. Click &ldquo;Refresh Worldwide Jobs&rdquo; above to fetch real
              global listings, or add a job manually.
            </CardContent>
          </Card>
        ) : (
          jobs.map((job) => (
            <Card key={job.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle>{job.title}</CardTitle>
                    <CardDescription>
                      {job.company}
                      {job.location ? ` • ${job.location}` : ""} • {job.employmentType} •{" "}
                      {job.source}
                    </CardDescription>
                  </div>
                  {job.matchScore !== null && (
                    <Badge variant={job.matchScore >= 75 ? "success" : "default"}>
                      {job.matchScore}% Match
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="line-clamp-2 text-xs text-muted-foreground">{job.description}</p>
                <div className="flex flex-wrap gap-1.5">
                  {job.skills.slice(0, 6).map((s) => (
                    <Badge key={s} variant="outline">
                      {s}
                    </Badge>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button size="sm" asChild>
                    <Link href={`/dashboard/one-click-apply?jobId=${job.id}`}>
                      <Zap className="h-3.5 w-3.5" /> Apply Now
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => runMatch(job.id)}>
                    <Target className="h-3.5 w-3.5" /> Match
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleSave(job)}>
                    <Bookmark className={`h-3.5 w-3.5 ${job.isSaved ? "fill-current" : ""}`} />
                    {job.isSaved ? "Saved" : "Save"}
                  </Button>
                  {isSafeHttpUrl(job.applicationUrl) && job.applicationUrl && (
                    <Button size="sm" variant="ghost" asChild>
                      <a href={job.applicationUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" /> Link
                      </a>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
