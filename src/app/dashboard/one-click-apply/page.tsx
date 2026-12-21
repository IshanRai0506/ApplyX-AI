"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { isSafeHttpUrl } from "@/lib/utils";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Puzzle,
  ShieldCheck,
  Zap,
} from "lucide-react";

interface JobSummary {
  id: string;
  title: string;
  company: string;
  location: string | null;
  employmentType: string;
  applicationUrl: string | null;
  matchScore: number | null;
}

interface PreparedPack {
  application: {
    id: string;
    company: string;
    jobTitle: string;
    status: string;
    applicationUrl: string | null;
    userConfirmed: boolean;
  };
  resumeVersion: { id: string; title: string; templateId: string };
  coverLetter: { id: string; content: string } | null;
  answers: Array<{ id: string; question: string; answer: string }>;
  readiness: {
    ready: boolean;
    score: number;
    missingRequired: string[];
    warnings: string[];
    checks: Array<{ key: string; label: string; passed: boolean; message: string }>;
  };
  atsInfo: {
    platform: string;
    autofillStrategy: string;
  };
  provider?: string;
  isFallback?: boolean;
  recommendedResume?: {
    id: string | null;
    title: string;
    reason: string;
  };
  aiNotice: string | null;
  copyReadyDetails: Record<string, string>;
}

function OneClickApplyContent() {
  const searchParams = useSearchParams();
  const initialJobId = searchParams.get("jobId") ?? "";
  const { toast } = useToast();

  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [resumes, setResumes] = useState<Array<{ id: string; title: string; isMaster: boolean }>>([]);
  const [loadingInputs, setLoadingInputs] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState(initialJobId);
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [tailorResume, setTailorResume] = useState(true);
  const [templateId, setTemplateId] = useState("ats-minimal");
  const [preparing, setPreparing] = useState(false);
  const [prepProgress, setPrepProgress] = useState(0);
  const [duplicateWarning, setDuplicateWarning] = useState<{
    existingId: string;
    status: string;
  } | null>(null);
  const [pack, setPack] = useState<PreparedPack | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingInputs(true);
    setLoadError(null);

    Promise.all([
      fetch("/api/jobs?limit=50").then((r) => (r.ok ? r.json() : Promise.reject(new Error("jobs")))),
      fetch("/api/resumes").then((r) => (r.ok ? r.json() : Promise.reject(new Error("resumes")))),
    ])
      .then(([jobsData, resumesData]) => {
        if (!active) return;
        const jobList: JobSummary[] = jobsData.jobs ?? [];
        setJobs(jobList);
        if (!selectedJobId && jobList[0]) {
          setSelectedJobId(jobList[0].id);
        }
        const resumeList = resumesData.resumes ?? [];
        setResumes(resumeList);
        const master = resumeList.find((r: { isMaster: boolean }) => r.isMaster);
        if (master && !selectedResumeId) setSelectedResumeId(master.id);
      })
      .catch(() => {
        if (!active) return;
        setLoadError("Could not load jobs or resumes. Refresh the page to retry.");
      })
      .finally(() => {
        if (active) setLoadingInputs(false);
      });

    return () => {
      active = false;
    };
  }, [selectedJobId, selectedResumeId]);

  const handlePrepare = async (allowDuplicate = false) => {
    if (!selectedJobId) return;
    setDuplicateWarning(null);
    setPreparing(true);
    setPrepProgress(20);

    const timer = setInterval(() => {
      setPrepProgress((p) => (p < 85 ? p + 15 : p));
    }, 500);

    try {
      const res = await fetch("/api/one-click-apply/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId: selectedJobId,
          resumeId: selectedResumeId || undefined,
          includeCoverLetter: true,
          tailorResume,
          templateId,
          allowDuplicate,
        }),
      });
      const data = await res.json();

      if (res.status === 409 && data.code === "DUPLICATE_APPLICATION") {
        setDuplicateWarning({
          existingId: data.existingApplicationId,
          status: data.existingStatus,
        });
        return;
      }

      if (!res.ok) {
        toast({ title: "Preparation failed", description: data.error, variant: "error" });
        return;
      }

      setPrepProgress(100);
      setPack(data);
      toast({
        title: "Application pack ready for review",
        description: "Review all documents before submitting externally.",
        variant: "success",
      });
    } finally {
      clearInterval(timer);
      setPreparing(false);
    }
  };

  const handleMarkPortalOpened = async () => {
    if (!pack || pack.application.status !== "READY_TO_APPLY") return;
    const res = await fetch(`/api/applications/${pack.application.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "AWAITING_SUBMISSION" }),
    });
    if (res.ok) {
      const data = await res.json();
      setPack((prev) =>
        prev
          ? {
              ...prev,
              application: {
                ...prev.application,
                status: data.application.status,
              },
            }
          : null
      );
      toast({
        title: "Marked as Opened Application Portal",
        description: "Status is Awaiting Submission until you confirm submitting.",
        variant: "success",
      });
    }
  };

  const handleConfirmSubmission = async () => {
    if (!pack) return;
    setConfirming(true);
    try {
      const res = await fetch(`/api/applications/${pack.application.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      if (!res.ok) {
        toast({ title: "Could not confirm submission", variant: "error" });
        return;
      }
      const data = await res.json();
      setPack((prev) =>
        prev
          ? {
              ...prev,
              application: {
                ...prev.application,
                status: data.application.status,
                userConfirmed: true,
              },
            }
          : null
      );
      toast({ title: "Application marked as Submitted!", variant: "success" });
    } finally {
      setConfirming(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: `Copied ${label}`, variant: "success" });
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="One-Click Apply"
        description="Prepare a complete, verified application pack in seconds—then review, autofill with the ApplyX Chrome Extension on supported portals, and confirm submission."
      />
      </PageEnter>

      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-sm text-red-700 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { step: "1", label: "Select Job & Resume", done: Boolean(selectedJobId) },
          { step: "2", label: "Generate Pack", done: Boolean(pack) },
          { step: "3", label: "Extension & Review", done: Boolean(pack?.readiness?.ready) },
          { step: "4", label: "Manual Submit & Confirm", done: Boolean(pack?.application?.userConfirmed) },
        ].map((item) => (
          <div
            key={item.step}
            className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs shadow-xs"
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-semibold tabular-nums ${
                item.done
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {item.done ? <Check className="h-3.5 w-3.5" /> : item.step}
            </span>
            <span className="font-medium text-foreground">{item.label}</span>
          </div>
        ))}
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground">
        <Puzzle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p className="leading-relaxed">
          <strong className="text-foreground">Human-in-the-loop extension workflow:</strong>{" "}
          After generating a pack, copy the Extension Pack JSON or open the official job link to
          assist supported portals. ApplyX never submits external applications automatically.
        </p>
      </div>

      <AiConsentBanner />

      {/* Job Selection & Trigger */}
      <Card>
        <CardHeader>
          <CardTitle>Select Target Job</CardTitle>
          <CardDescription>
            Choose a job from your discovery feed or analyzer to generate your application pack.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              options={
                jobs.length > 0
                  ? jobs.map((j) => ({
                      value: j.id,
                      label: `${j.title} — ${j.company}${
                        j.matchScore !== null ? ` (${j.matchScore}% match)` : ""
                      }`,
                    }))
                  : [{ value: "", label: "No jobs available — add a job in Job Discovery" }]
              }
            />
            <Select
              value={selectedResumeId}
              onChange={(e) => setSelectedResumeId(e.target.value)}
              options={[
                { value: "", label: "Auto-recommend best resume" },
                ...resumes.map((r) => ({
                  value: r.id,
                  label: `${r.title}${r.isMaster ? " (Default)" : ""}`,
                })),
              ]}
            />
            <Select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              options={[
                { value: "ats-minimal", label: "Resume: ATS Minimal" },
                { value: "professional", label: "Resume: Professional" },
                { value: "modern-professional", label: "Resume: Modern Professional" },
                { value: "software-engineer", label: "Resume: Software Engineer" },
                { value: "graduate-fresher", label: "Resume: Graduate / Fresher" },
              ]}
            />
            <Button disabled={preparing || loadingInputs || !selectedJobId} aria-busy={preparing} onClick={() => handlePrepare(false)}>
              {preparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {preparing ? "Preparing Pack..." : "APPLY NOW (Prepare Pack)"}
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={tailorResume}
              onChange={(e) => setTailorResume(e.target.checked)}
            />
            <span>Tailor resume &amp; cover letter to this job using Gemini (when consented)</span>
          </label>

          {preparing && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Preparing tailored resume, cover letter, answers &amp; readiness check...</span>
                <span>{prepProgress}%</span>
              </div>
              <Progress value={prepProgress} />
            </div>
          )}

          {duplicateWarning && (
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm sm:flex-row sm:items-center">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-medium">Duplicate Application Warning</p>
                  <p className="text-xs text-muted-foreground">
                    You already have an application for this job (status: {duplicateWarning.status}).
                  </p>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => handlePrepare(true)}>
                Prepare New Pack Anyway
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Final Review Screen */}
      {pack && (
        <div className="space-y-6">
          {pack.aiNotice && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              {pack.aiNotice}
            </div>
          )}

          <Card className="border-indigo-500/40">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>
                    Final Review: {pack.application.jobTitle} — {pack.application.company}
                  </CardTitle>
                  <CardDescription>
                    ATS Strategy: {pack.atsInfo.platform} ({pack.atsInfo.autofillStrategy})
                  </CardDescription>
                  {pack.recommendedResume && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Resume Selection: {pack.recommendedResume.reason}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pack.provider && (
                    <Badge variant={pack.isFallback ? "warning" : "success"}>
                      AI: {pack.provider.toUpperCase()}
                    </Badge>
                  )}
                  <Badge variant={pack.application.userConfirmed ? "success" : "default"}>
                    Status: {pack.application.status}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Readiness Checks */}
              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">
                    Application Readiness ({pack.readiness.score}%)
                  </span>
                  <Badge variant={pack.readiness.ready ? "success" : "warning"}>
                    {pack.readiness.ready ? "Ready to Apply" : "Needs Attention"}
                  </Badge>
                </div>
                <ul className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                  {pack.readiness.checks.map((c) => (
                    <li key={c.key} className="flex items-center gap-2">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          c.passed ? "text-emerald-600" : "text-amber-500"
                        }`}
                      />
                      <span>{c.message}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Copy-Ready Personal Details & Documents */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-border p-4">
                  <p className="text-sm font-semibold">Copy-Ready Candidate Details</p>
                  <div className="space-y-1.5 text-xs">
                    {Object.entries(pack.copyReadyDetails).map(
                      ([k, v]) =>
                        v && (
                          <div key={k} className="flex items-center justify-between gap-2">
                            <span className="capitalize text-muted-foreground">{k}:</span>
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium">{v}</span>
                              <button
                                type="button"
                                aria-label={`Copy ${k}`}
                                onClick={() => copyText(v, k)}
                                className="rounded p-1 hover:bg-muted"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )
                    )}
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-border p-4">
                  <p className="text-sm font-semibold">Tailored Documents</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" asChild>
                      <a
                        href={`/api/resumes/export?versionId=${pack.resumeVersion.id}&format=pdf`}
                      >
                        <Download className="h-3.5 w-3.5" /> Tailored Resume (PDF)
                      </a>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <a
                        href={`/api/resumes/export?versionId=${pack.resumeVersion.id}&format=docx`}
                      >
                        <Download className="h-3.5 w-3.5" /> Tailored Resume (DOCX)
                      </a>
                    </Button>
                  </div>
                  {pack.coverLetter && (
                    <div className="space-y-1.5 pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium">Cover Letter</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => copyText(pack.coverLetter!.content, "cover letter")}
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </Button>
                      </div>
                      <p className="max-h-28 overflow-auto rounded bg-muted p-2 text-xs text-muted-foreground">
                        {pack.coverLetter.content}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Prepared Answers */}
              {pack.answers.length > 0 && (
                <div className="space-y-3">
                  <p className="text-sm font-semibold">Prepared Application Answers</p>
                  {pack.answers.map((ans) => (
                    <div key={ans.id} className="rounded-xl border border-border p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold">{ans.question}</p>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => copyText(ans.answer, "answer")}
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </Button>
                      </div>
                      <p className="mt-1.5 text-muted-foreground">{ans.answer}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Explicit Approval & Submission Gate */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4">
                <div className="flex items-start gap-2 text-xs">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <div>
                    <p className="font-semibold text-foreground">
                      Step 1: Open Official Page &amp; Submit • Step 2: Confirm Submission
                    </p>
                    <p className="text-muted-foreground">
                      ApplyX AI never submits external applications without your explicit review and
                      confirmation.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      const extPack = {
                        applicationId: pack.application.id,
                        jobTitle: pack.application.jobTitle,
                        company: pack.application.company,
                        candidate: pack.copyReadyDetails,
                        coverLetter: pack.coverLetter?.content ?? "",
                        answers: pack.answers.map((a) => ({
                          question: a.question,
                          answer: a.answer,
                        })),
                      };
                      copyText(JSON.stringify(extPack, null, 2), "Extension Pack JSON");
                    }}
                  >
                    <Copy className="h-4 w-4" /> Copy Extension Pack JSON
                  </Button>
                  {isSafeHttpUrl(pack.application.applicationUrl) && pack.application.applicationUrl && (
                    <Button variant="outline" asChild onClick={handleMarkPortalOpened}>
                      <a
                        href={pack.application.applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="h-4 w-4" /> Open Official Application
                      </a>
                    </Button>
                  )}
                  {pack.application.status === "READY_TO_APPLY" && (
                    <Button variant="outline" onClick={handleMarkPortalOpened}>
                      Opened Application Portal
                    </Button>
                  )}
                  <Badge variant="outline">
                    Status: {pack.application.status.replace(/_/g, " ")}
                  </Badge>
                  <Button
                    disabled={confirming || pack.application.userConfirmed}
                    onClick={handleConfirmSubmission}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {pack.application.userConfirmed
                      ? "Submission Confirmed"
                      : confirming
                      ? "Confirming..."
                      : "I Have Submitted — Mark Submitted"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function OneClickApplyPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-14 w-64" />
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
          <Skeleton className="h-40 w-full" />
        </div>
      }
    >
      <OneClickApplyContent />
    </Suspense>
  );
}
