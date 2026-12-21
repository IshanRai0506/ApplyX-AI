"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { Download, Loader2, Pencil, PenTool, Save, Trash2 } from "lucide-react";
import type { TailoredResumeContent } from "@/lib/validations/ai";

interface ResumeVersionItem {
  id: string;
  title: string;
  templateId: string;
  versionNumber: number;
  contentJson: TailoredResumeContent;
  missingMetrics: string[];
}

export default function ResumeBuilderPage() {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<Array<{ id: string; title: string; company: string }>>([]);
  const [originalResumes, setOriginalResumes] = useState<Array<{ id: string; title: string; isMaster: boolean }>>([]);
  const [baseResumeId, setBaseResumeId] = useState("");
  const [versions, setVersions] = useState<ResumeVersionItem[]>([]);
  const [renamingVersion, setRenamingVersion] = useState(false);
  const [versionTitleDraft, setVersionTitleDraft] = useState("");
  const [selectedJobId, setSelectedJobId] = useState("");
  const [templateId, setTemplateId] = useState("ats-minimal");
  const [customTitle, setCustomTitle] = useState("");
  const [jobDesc, setJobDesc] = useState("");
  const [loading, setLoading] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingVersion, setDeletingVersion] = useState(false);
  const [version, setVersion] = useState<ResumeVersionItem | null>(null);
  const [baseline, setBaseline] = useState<TailoredResumeContent | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [editableSummary, setEditableSummary] = useState("");

  useEffect(() => {
    fetch("/api/jobs?limit=50")
      .then((r) => r.json())
      .then((d) => setJobs(d.jobs ?? []))
      .catch(() => {});

    fetch("/api/resumes")
      .then((r) => r.json())
      .then((d) => {
        const list = d.resumes ?? [];
        setOriginalResumes(list);
        const master = list.find((r: { isMaster: boolean }) => r.isMaster);
        if (master) setBaseResumeId(master.id);
      })
      .catch(() => {});

    fetch("/api/ai/tailor-resume")
      .then((r) => r.json())
      .then((d) => {
        const list = d.versions ?? [];
        setVersions(list);
        if (list[0]) {
          setVersion(list[0]);
          setEditableSummary(list[0].contentJson?.summary ?? "");
        }
        if (d.profile) {
          setBaseline({
            fullName: d.profile.fullName ?? d.profile.email,
            email: d.profile.email,
            phone: d.profile.phone,
            location: d.profile.location,
            links: [d.profile.linkedinUrl, d.profile.githubUrl, d.profile.portfolioUrl].filter(Boolean),
            summary: d.profile.summary ?? "",
            skills: (d.profile.skills ?? []).map((s: { name: string }) => s.name),
            experiences: (d.profile.experiences ?? []).map((e: { company: string; title: string; location: string | null; startDate: string | null; endDate: string | null; highlights: string[] }) => ({
              company: e.company,
              title: e.title,
              location: e.location,
              startDate: e.startDate,
              endDate: e.endDate,
              highlights: e.highlights,
            })),
            projects: (d.profile.projects ?? []).map((p: { name: string; technologies: string[]; highlights: string[] }) => ({
              name: p.name,
              technologies: p.technologies,
              highlights: p.highlights,
            })),
            educations: (d.profile.educations ?? []).map((ed: { institution: string; degree: string; fieldOfStudy: string | null; endDate: string | null; gpa: string | null }) => ({
              institution: ed.institution,
              degree: ed.degree,
              fieldOfStudy: ed.fieldOfStudy,
              endDate: ed.endDate,
              gpa: ed.gpa,
            })),
            certifications: [],
            missingKeywords: [],
            missingMetricsQuestions: [],
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAiNotice(null);
    try {
      const res = await fetch("/api/ai/tailor-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId: selectedJobId || undefined,
          baseResumeId: baseResumeId || undefined,
          jobTitle: customTitle || undefined,
          jobDescription: jobDesc || undefined,
          templateId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Generation failed", description: data.error, variant: "error" });
        return;
      }
      setVersion(data.version);
      setEditableSummary(data.version.contentJson?.summary ?? "");
      if (data.baseline) setBaseline(data.baseline);
      setAiNotice(data.aiNotice ?? null);
      setVersions((prev) => [data.version, ...prev]);
      toast({
        title: data.isFallback
          ? "Resume tailored locally (deterministic fallback)"
          : `Tailored resume generated via ${data.provider ?? "AI"}!`,
        description: data.isFallback ? data.aiNotice : undefined,
        variant: data.isFallback ? "default" : "success",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!version) return;
    setSavingEdit(true);
    try {
      const updatedContent: TailoredResumeContent = {
        ...version.contentJson,
        summary: editableSummary,
      };
      const res = await fetch("/api/ai/tailor-resume", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          versionId: version.id,
          contentJson: updatedContent,
        }),
      });
      if (!res.ok) {
        toast({ title: "Failed to save edits", variant: "error" });
        return;
      }
      const data = await res.json();
      setVersion(data.version);
      toast({ title: "Resume version updated!", variant: "success" });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRenameVersion = async () => {
    if (!version || !versionTitleDraft.trim()) return;
    const res = await fetch("/api/ai/tailor-resume", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        versionId: version.id,
        title: versionTitleDraft.trim(),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setVersion(data.version);
      setVersions((prev) => prev.map((v) => (v.id === data.version.id ? data.version : v)));
      setRenamingVersion(false);
      toast({ title: "Version renamed", variant: "success" });
    }
  };

  const handleDeleteVersion = () => {
    if (!version) return;
    setDeleteDialogOpen(true);
  };

  const confirmDeleteVersion = async () => {
    if (!version || deletingVersion) return;
    setDeletingVersion(true);
    try {
      const res = await fetch(`/api/ai/tailor-resume?versionId=${version.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const remaining = versions.filter((v) => v.id !== version.id);
        setVersions(remaining);
        setVersion(remaining[0] ?? null);
        setEditableSummary(remaining[0]?.contentJson?.summary ?? "");
        setDeleteDialogOpen(false);
        toast({ title: "Resume version deleted", variant: "success" });
      } else {
        toast({ title: "Could not delete resume version", variant: "error" });
      }
    } finally {
      setDeletingVersion(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="AI Resume Builder"
        description="Generate factually grounded, job-tailored resumes across templates, compare against your original profile, edit, and export PDF or DOCX."
      />
      </PageEnter>

      <AiConsentBanner />

      <Card>
        <CardHeader>
          <CardTitle>Configure Tailored Resume</CardTitle>
          <CardDescription>
            Zero fabricated facts: missing metrics are flagged as questions for you to supply.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleGenerate} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Select
                value={baseResumeId}
                onChange={(e) => setBaseResumeId(e.target.value)}
                options={[
                  { value: "", label: "Source: Verified Master Profile" },
                  ...originalResumes.map((r) => ({
                    value: r.id,
                    label: `Resume: ${r.title}${r.isMaster ? " (Default)" : ""}`,
                  })),
                ]}
              />
              <Select
                value={selectedJobId}
                onChange={(e) => setSelectedJobId(e.target.value)}
                options={[
                  { value: "", label: "Optional: Select saved/discovered job..." },
                  ...jobs.map((j) => ({ value: j.id, label: `${j.title} — ${j.company}` })),
                ]}
              />
              <Select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                options={[
                  { value: "ats-minimal", label: "Template: ATS Minimal" },
                  { value: "professional", label: "Template: Professional" },
                  { value: "modern-professional", label: "Template: Modern Professional" },
                  { value: "software-engineer", label: "Template: Software Engineer" },
                  { value: "graduate-fresher", label: "Template: Graduate / Fresher" },
                ]}
              />
              <Input
                placeholder="Target Role Title (if no job selected)"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
              />
            </div>
            {!selectedJobId && (
              <Textarea
                placeholder="Paste target job description (optional)..."
                value={jobDesc}
                onChange={(e) => setJobDesc(e.target.value)}
              />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={loading}>
                <PenTool className="h-4 w-4" />
                {loading ? "Tailoring Resume..." : "Generate Tailored Resume"}
              </Button>
              {versions.length > 0 && (
                <Select
                  className="w-72"
                  value={version?.id ?? ""}
                  onChange={(e) => {
                    const found = versions.find((v) => v.id === e.target.value);
                    if (found) {
                      setVersion(found);
                      setEditableSummary(found.contentJson?.summary ?? "");
                    }
                  }}
                  options={versions.map((v) => ({
                    value: v.id,
                    label: `v${v.versionNumber}: ${v.title}`,
                  }))}
                />
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {aiNotice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          {aiNotice}
        </div>
      )}

      {!version && (
        <EmptyState
          icon={<PenTool className="h-5 w-5" />}
          title="No tailored resume versions yet"
          description="Select a target job or paste a description above to generate your first factually grounded resume version."
        />
      )}

      {version && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex-1">
                {renamingVersion ? (
                  <div className="flex items-center gap-2">
                    <Input
                      value={versionTitleDraft}
                      onChange={(e) => setVersionTitleDraft(e.target.value)}
                      className="h-8 text-sm"
                    />
                    <Button size="sm" onClick={handleRenameVersion}>
                      Save
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRenamingVersion(false)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <CardTitle>Tailored Resume — {version.title}</CardTitle>
                )}
                <CardDescription>
                  Template: {version.templateId} • v{version.versionNumber}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setVersionTitleDraft(version.title);
                    setRenamingVersion(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={handleDeleteVersion}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a href={`/api/resumes/export?versionId=${version.id}&format=pdf`}>
                    <Download className="h-3.5 w-3.5" /> PDF
                  </a>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a href={`/api/resumes/export?versionId=${version.id}&format=docx`}>
                    <Download className="h-3.5 w-3.5" /> DOCX
                  </a>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                <label className="text-xs font-semibold">Edit Tailored Summary</label>
                <Textarea
                  value={editableSummary}
                  onChange={(e) => setEditableSummary(e.target.value)}
                />
                <Button size="sm" variant="outline" disabled={savingEdit} onClick={handleSaveEdit}>
                  <Save className="h-3.5 w-3.5" /> {savingEdit ? "Saving..." : "Save Edits"}
                </Button>
              </div>

              <div className="space-y-4 rounded-lg border border-border bg-white p-6 text-slate-900">
                <div>
                  <h2 className="text-xl font-bold">{version.contentJson.fullName}</h2>
                  <p className="text-xs text-slate-600">
                    {[
                      version.contentJson.email,
                      version.contentJson.phone,
                      version.contentJson.location,
                      ...version.contentJson.links,
                    ]
                      .filter(Boolean)
                      .join(" | ")}
                  </p>
                </div>
                {version.contentJson.summary && (
                  <div>
                    <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                      Summary
                    </h3>
                    <p className="mt-1.5 text-sm">{version.contentJson.summary}</p>
                  </div>
                )}
                {version.contentJson.skills.length > 0 && (
                  <div>
                    <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                      Skills (Prioritized for Role)
                    </h3>
                    <p className="mt-1.5 text-xs">{version.contentJson.skills.join(" • ")}</p>
                  </div>
                )}
                {version.contentJson.experiences.length > 0 && (
                  <div>
                    <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                      Experience
                    </h3>
                    <div className="mt-2 space-y-2.5">
                      {version.contentJson.experiences.map((e, i) => (
                        <div key={i}>
                          <p className="text-sm font-semibold">
                            {e.title} — {e.company}
                          </p>
                          <ul className="mt-1 list-disc pl-4 text-xs text-slate-700">
                            {e.highlights.map((h, j) => (
                              <li key={j}>{h}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Original vs. Tailored Comparison</CardTitle>
                <CardDescription>Meaningful changes from your master profile</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div>
                  <p className="font-semibold">Skill Order</p>
                  <p className="mt-1 text-muted-foreground">
                    <strong>Original:</strong>{" "}
                    {baseline?.skills.slice(0, 6).join(", ") || "None listed"}
                  </p>
                  <p className="mt-1 text-indigo-600 dark:text-indigo-400">
                    <strong>Tailored:</strong>{" "}
                    {version.contentJson.skills.slice(0, 6).join(", ") || "None"}
                  </p>
                </div>
                <div>
                  <p className="font-semibold">Summary Updated</p>
                  <p className="mt-1 text-muted-foreground">
                    {baseline?.summary !== version.contentJson.summary
                      ? "Tailored summary differs from master profile."
                      : "Matches master profile summary."}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Factuality &amp; Keyword Notes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div>
                  <p className="font-medium">Missing Keywords</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {version.contentJson.missingKeywords.map((k) => (
                      <Badge key={k} variant="warning">
                        {k}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-medium">Metrics Needed (Not Invented)</p>
                  {version.missingMetrics.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">No missing metric prompts.</p>
                  ) : (
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {version.missingMetrics.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <Dialog open={deleteDialogOpen} onOpenChange={(open) => !open && !deletingVersion && setDeleteDialogOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete resume version?</DialogTitle>
            <DialogDescription>
              Delete generated version &ldquo;{version?.title}&rdquo;? Your original resumes remain
              untouched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" disabled={deletingVersion} onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={deletingVersion} onClick={confirmDeleteVersion}>
              {deletingVersion ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {deletingVersion ? "Deleting..." : "Delete Version"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
