"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { useToast } from "@/components/ui/toast";
import { AlertCircle, Loader2, Plus, Save, Trash2 } from "lucide-react";

interface ProfileRecord {
  fullName: string | null;
  email: string;
  phone: string | null;
  location: string | null;
  headline: string | null;
  summary: string | null;
  linkedinUrl: string | null;
  githubUrl: string | null;
  portfolioUrl: string | null;
  educations: Array<{
    id: string;
    institution: string;
    degree: string;
    fieldOfStudy: string | null;
    endDate: string | null;
    provenance: string;
  }>;
  experiences: Array<{
    id: string;
    company: string;
    title: string;
    startDate: string | null;
    endDate: string | null;
    highlights: string[];
    provenance: string;
  }>;
  projects: Array<{
    id: string;
    name: string;
    description: string | null;
    technologies: string[];
    provenance: string;
  }>;
  skills: Array<{ id: string; name: string; category: string; provenance: string }>;
  certifications: Array<{ id: string; name: string; issuer: string; provenance: string }>;
  preferences?: {
    discoveryEnabled: boolean;
    discoveryScope: string;
    preferredTitles: string[];
    countries: string[];
    cities: string[];
    excludedCompanies: string[];
    targetSalaryMin: number | null;
    visaSponsorshipRequired: boolean;
    openToRelocation: boolean;
  } | null;
}

export default function ProfilePage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);

  // Basic fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [headline, setHeadline] = useState("");
  const [summary, setSummary] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");

  // Quick-add forms
  const [newSkill, setNewSkill] = useState("");
  const [eduInst, setEduInst] = useState("");
  const [eduDeg, setEduDeg] = useState("");
  const [expComp, setExpComp] = useState("");
  const [expTitle, setExpTitle] = useState("");
  const [expHighlight, setExpHighlight] = useState("");
  const [projName, setProjName] = useState("");
  const [projTech, setProjTech] = useState("");

  // Worldwide Discovery Preferences
  const [discoveryEnabled, setDiscoveryEnabled] = useState(true);
  const [discoveryScope, setDiscoveryScope] = useState("WORLDWIDE");
  const [prefTitlesCsv, setPrefTitlesCsv] = useState("");
  const [prefCountriesCsv, setPrefCountriesCsv] = useState("");
  const [prefExcludedCsv, setPrefExcludedCsv] = useState("");
  const [targetSalaryMin, setTargetSalaryMin] = useState("");
  const [visaRequired, setVisaRequired] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/profile");
      if (!res.ok) throw new Error("load failed");
      const data = await res.json();
      if (data.profile) {
        setProfile(data.profile);
        setFullName(data.profile.fullName ?? "");
        setPhone(data.profile.phone ?? "");
        setLocation(data.profile.location ?? "");
        setHeadline(data.profile.headline ?? "");
        setSummary(data.profile.summary ?? "");
        setLinkedinUrl(data.profile.linkedinUrl ?? "");
        setGithubUrl(data.profile.githubUrl ?? "");
        setPortfolioUrl(data.profile.portfolioUrl ?? "");
        if (data.profile.preferences) {
          setDiscoveryEnabled(data.profile.preferences.discoveryEnabled ?? true);
          setDiscoveryScope(data.profile.preferences.discoveryScope ?? "WORLDWIDE");
          setPrefTitlesCsv((data.profile.preferences.preferredTitles ?? []).join(", "));
          setPrefCountriesCsv((data.profile.preferences.countries ?? []).join(", "));
          setPrefExcludedCsv((data.profile.preferences.excludedCompanies ?? []).join(", "));
          setTargetSalaryMin(
            data.profile.preferences.targetSalaryMin
              ? String(data.profile.preferences.targetSalaryMin)
              : ""
          );
          setVisaRequired(Boolean(data.profile.preferences.visaSponsorshipRequired));
        }
      }
    } catch {
      setLoadError("Could not load your profile. Please retry.");
      toast({ title: "Failed to load profile", variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSaveBasic = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName || undefined,
          phone: phone || null,
          location: location || null,
          headline: headline || null,
          summary: summary || null,
          summaryProvenance: "USER_APPROVED",
          linkedinUrl: linkedinUrl || null,
          githubUrl: githubUrl || null,
          portfolioUrl: portfolioUrl || null,
        }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Profile saved", variant: "success" });
      await loadProfile();
    } catch {
      toast({ title: "Failed to save profile", variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  const addSection = async (section: string, data: Record<string, unknown>) => {
    try {
      const res = await fetch("/api/profile/sections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, data }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Added to profile", variant: "success" });
      await loadProfile();
    } catch {
      toast({ title: "Failed to add item", variant: "error" });
    }
  };

  const deleteSection = async (section: string, id: string) => {
    try {
      const res = await fetch("/api/profile/sections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, id }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Removed item", variant: "success" });
      await loadProfile();
    } catch {
      toast({ title: "Failed to remove item", variant: "error" });
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="Candidate Profile"
        description="Your verified source of truth for AI resume tailoring, cover letters, and One-Click Apply."
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/resumes">Resume Library</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/analyzer">Job Analyzer</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/tracker">App Tracker</Link>
            </Button>
          </>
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
          <Button size="sm" variant="outline" onClick={loadProfile}>
            Retry
          </Button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Personal Details &amp; Summary</CardTitle>
          <CardDescription>Contact information and professional links</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveBasic} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="p-name">Full Name</Label>
                <Input id="p-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-phone">Phone</Label>
                <Input id="p-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-loc">Location</Label>
                <Input id="p-loc" value={location} onChange={(e) => setLocation(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-head">Headline</Label>
                <Input id="p-head" value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="p-sum">Professional Summary</Label>
              <Textarea id="p-sum" value={summary} onChange={(e) => setSummary(e.target.value)} />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="p-li">LinkedIn URL</Label>
                <Input
                  id="p-li"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://linkedin.com/in/..."
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-gh">GitHub URL</Label>
                <Input
                  id="p-gh"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/..."
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-pf">Portfolio URL</Label>
                <Input
                  id="p-pf"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>
            </div>

            <Button type="submit" disabled={saving} aria-busy={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Saving..." : "Save Personal Info"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Skills */}
      <Card>
        <CardHeader>
          <CardTitle>Skills</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {profile?.skills.map((s) => (
              <Badge key={s.id} variant="secondary" className="gap-1.5 py-1">
                <span>{s.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${s.name}`}
                  onClick={() => deleteSection("skill", s.id)}
                  className="hover:text-destructive"
                >
                  ×
                </button>
              </Badge>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={newSkill}
              onChange={(e) => setNewSkill(e.target.value)}
              placeholder="Add a skill (e.g., TypeScript)"
            />
            <Button
              type="button"
              onClick={async () => {
                if (!newSkill.trim()) return;
                await addSection("skill", { name: newSkill.trim(), category: "TECHNICAL" });
                setNewSkill("");
              }}
            >
              <Plus className="h-4 w-4" /> Add
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Experience */}
      <Card>
        <CardHeader>
          <CardTitle>Work Experience &amp; Internships</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {profile?.experiences.map((exp) => (
            <div key={exp.id} className="flex items-start justify-between rounded-lg border p-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-medium">
                    {exp.title} — {exp.company}
                  </p>
                  <Badge variant="outline">{exp.provenance}</Badge>
                </div>
                {exp.highlights.length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
                    {exp.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete experience"
                onClick={() => deleteSection("experience", exp.id)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
          <div className="grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2">
            <Input
              placeholder="Company"
              value={expComp}
              onChange={(e) => setExpComp(e.target.value)}
            />
            <Input
              placeholder="Role / Title"
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
            />
            <Input
              className="sm:col-span-2"
              placeholder="Key accomplishment"
              value={expHighlight}
              onChange={(e) => setExpHighlight(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                if (!expComp.trim() || !expTitle.trim()) return;
                await addSection("experience", {
                  company: expComp.trim(),
                  title: expTitle.trim(),
                  highlights: expHighlight.trim() ? [expHighlight.trim()] : [],
                });
                setExpComp("");
                setExpTitle("");
                setExpHighlight("");
              }}
            >
              <Plus className="h-4 w-4" /> Add Experience
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Education & Projects */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Education</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {profile?.educations.map((ed) => (
              <div key={ed.id} className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="text-sm font-medium">{ed.degree}</p>
                  <p className="text-xs text-muted-foreground">{ed.institution}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete education"
                  onClick={() => deleteSection("education", ed.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <Input
                placeholder="Institution"
                value={eduInst}
                onChange={(e) => setEduInst(e.target.value)}
              />
              <Input
                placeholder="Degree (e.g. B.S. Computer Science)"
                value={eduDeg}
                onChange={(e) => setEduDeg(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  if (!eduInst.trim() || !eduDeg.trim()) return;
                  await addSection("education", {
                    institution: eduInst.trim(),
                    degree: eduDeg.trim(),
                  });
                  setEduInst("");
                  setEduDeg("");
                }}
              >
                <Plus className="h-4 w-4" /> Add Education
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Projects</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {profile?.projects.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">{p.technologies.join(", ")}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete project"
                  onClick={() => deleteSection("project", p.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <Input
                placeholder="Project name"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
              />
              <Input
                placeholder="Technologies (comma-separated)"
                value={projTech}
                onChange={(e) => setProjTech(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  if (!projName.trim()) return;
                  await addSection("project", {
                    name: projName.trim(),
                    technologies: projTech
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                  });
                  setProjName("");
                  setProjTech("");
                }}
              >
                <Plus className="h-4 w-4" /> Add Project
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Worldwide Job Discovery Preferences */}
      <Card>
        <CardHeader>
          <CardTitle>Career &amp; Worldwide Discovery Preferences</CardTitle>
          <CardDescription>
            Configure how ApplyX AI filters, scores, and notifies you during daily worldwide job
            discovery.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pref-scope">Discovery Scope</Label>
              <select
                id="pref-scope"
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                value={discoveryScope}
                onChange={(e) => setDiscoveryScope(e.target.value)}
              >
                <option value="WORLDWIDE">Worldwide (All Countries &amp; Remote)</option>
                <option value="SELECTED_COUNTRIES">Selected Countries Only</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pref-sal">Minimum Target Salary (USD)</Label>
              <Input
                id="pref-sal"
                type="number"
                placeholder="e.g. 60000"
                value={targetSalaryMin}
                onChange={(e) => setTargetSalaryMin(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pref-titles">Target Job Titles (comma-separated)</Label>
              <Input
                id="pref-titles"
                placeholder="Software Engineer, Backend Developer, ML Engineer"
                value={prefTitlesCsv}
                onChange={(e) => setPrefTitlesCsv(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pref-countries">Target Countries (comma-separated)</Label>
              <Input
                id="pref-countries"
                placeholder="United States, Germany, India, Canada"
                value={prefCountriesCsv}
                onChange={(e) => setPrefCountriesCsv(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pref-excl">Excluded Companies (comma-separated)</Label>
            <Input
              id="pref-excl"
              placeholder="Companies you do not want to match"
              value={prefExcludedCsv}
              onChange={(e) => setPrefExcludedCsv(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={discoveryEnabled}
                onChange={(e) => setDiscoveryEnabled(e.target.checked)}
              />
              <span>Enable daily automatic job discovery</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={visaRequired}
                onChange={(e) => setVisaRequired(e.target.checked)}
              />
              <span>Require visa sponsorship</span>
            </label>
          </div>
          <Button
            type="button"
            onClick={() =>
              addSection("preferences", {
                discoveryEnabled,
                discoveryScope,
                preferredTitles: prefTitlesCsv.split(",").map((s) => s.trim()).filter(Boolean),
                countries: prefCountriesCsv.split(",").map((s) => s.trim()).filter(Boolean),
                excludedCompanies: prefExcludedCsv.split(",").map((s) => s.trim()).filter(Boolean),
                targetSalaryMin: targetSalaryMin ? Number(targetSalaryMin) : null,
                visaSponsorshipRequired: visaRequired,
              })
            }
          >
            <Save className="h-4 w-4" /> Save Discovery Preferences
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
