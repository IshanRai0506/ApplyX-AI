"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { EmptyState } from "@/components/ui/empty-state";
import { Loader2, RefreshCw, Sparkles, Target, Zap } from "lucide-react";

interface CareerInsights {
  targetRoles: string[];
  strengths: string[];
  skillGaps: string[];
  actionPlan: string[];
  jobRecommendations: Array<{
    jobId: string;
    title: string;
    company: string;
    fitReason: string;
    priority: "HIGH" | "MEDIUM" | "LOW";
  }>;
}

interface JobOption {
  id: string;
  title: string;
  company: string;
}

interface MatchReport {
  overallScore: number;
  technicalSkillScore: number;
  educationScore: number;
  experienceScore: number;
  projectScore: number;
  keywordScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  relevantProjects: string[];
  relevantExperiences: string[];
  gaps: string[];
  learningAreas: string[];
  explanation: string;
}

export default function MatchesPage() {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<JobOption[]>([]);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [match, setMatch] = useState<MatchReport | null>(null);
  const [matchProvider, setMatchProvider] = useState<string | null>(null);
  const [matchNotice, setMatchNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [insights, setInsights] = useState<CareerInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsProvider, setInsightsProvider] = useState<string | null>(null);
  const [insightsNotice, setInsightsNotice] = useState<string | null>(null);
  const [insightsConsentRequired, setInsightsConsentRequired] = useState(false);

  useEffect(() => {
    fetch("/api/jobs?limit=50")
      .then((r) => r.json())
      .then((d) => {
        const list = d.jobs ?? [];
        setJobs(list);
        if (list[0]) setSelectedJobId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const handleCalculate = async () => {
    if (!selectedJobId) return;
    setLoading(true);
    setMatchNotice(null);
    setMatchProvider(null);
    try {
      const res = await fetch("/api/jobs/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: selectedJobId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Match failed", description: data.error, variant: "error" });
        return;
      }
      setMatch(data.match);
      setMatchProvider(data.provider ?? null);
      setMatchNotice(data.isFallback ? data.notice ?? "Calculated locally." : null);
      toast({
        title: data.isFallback ? "Compatibility calculated (local fallback)" : "AI match analysis ready!",
        variant: data.isFallback ? "default" : "success",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleLoadCareerInsights = async (localOnly = false) => {
    setInsightsLoading(true);
    setInsightsNotice(null);
    setInsightsConsentRequired(false);
    try {
      const res = await fetch("/api/ai/career-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ localOnly }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 && data.code === "AI_CONSENT_REQUIRED") {
          setInsightsConsentRequired(true);
        }
        toast({ title: "Career insights unavailable", description: data.error, variant: "error" });
        return;
      }
      setInsights(data.insights);
      setInsightsProvider(data.provider ?? null);
      setInsightsNotice(data.isFallback ? data.notice ?? "Generated locally." : null);
      toast({
        title: data.isFallback
          ? "Career recommendations ready (local fallback)"
          : "Gemini career recommendations ready!",
        variant: data.isFallback ? "default" : "success",
      });
    } finally {
      setInsightsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="Career Insights & Job Matching"
        description="Weighted compatibility scoring, Gemini AI match explanations, skill-gap analysis, and personalized job recommendations."
      />
      </PageEnter>

      <AiConsentBanner />

      <Card>
        <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row">
          <Select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            options={
              jobs.length > 0
                ? jobs.map((j) => ({ value: j.id, label: `${j.title} — ${j.company}` }))
                : [{ value: "", label: "No jobs available — add a job first" }]
            }
          />
          <Button onClick={handleCalculate} disabled={loading || !selectedJobId} aria-busy={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Target className="h-4 w-4" />}
            {loading ? "Calculating..." : "Analyze Compatibility"}
          </Button>
          <Button
            variant="outline"
            onClick={() => handleLoadCareerInsights(false)}
            disabled={insightsLoading}
            aria-busy={insightsLoading}
          >
            {insightsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {insightsLoading ? "Analyzing..." : "Career & Job Recommendations"}
          </Button>
          {selectedJobId && (
            <Button variant="outline" asChild>
              <Link href={`/dashboard/one-click-apply?jobId=${selectedJobId}`}>
                <Zap className="h-4 w-4" /> One-Click Apply
              </Link>
            </Button>
          )}
        </CardContent>
      </Card>

      {matchNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          <span>{matchNotice}</span>
          <Button size="sm" variant="outline" onClick={handleCalculate} disabled={loading}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry AI Match
          </Button>
        </div>
      )}

      {insightsConsentRequired && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-900 dark:text-indigo-200">
          <span>
            Accept <strong>External AI Processing Consent</strong> to generate Gemini career &amp;
            job recommendations, or run locally.
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={async () => {
                await fetch("/api/ai/consent", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ decision: "ACCEPT" }),
                });
                await handleLoadCareerInsights(false);
              }}
            >
              Accept &amp; Retry with Gemini
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleLoadCareerInsights(true)}>
              Generate Locally
            </Button>
          </div>
        </div>
      )}

      {insightsNotice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          {insightsNotice}
        </div>
      )}

      {!match && !insights && (
        <EmptyState
          icon={<Target className="h-5 w-5" />}
          title="Ready to analyze your fit"
          description="Choose a job above and click Analyze Compatibility, or generate personalized career recommendations from your verified profile."
        />
      )}

      {insights && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Career &amp; Personalized Job Recommendations</CardTitle>
                <CardDescription>
                  Target roles, skill gaps, and recommended opportunities grounded in your profile.
                </CardDescription>
              </div>
              {insightsProvider && (
                <Badge variant={insightsProvider === "deterministic" ? "warning" : "success"}>
                  Source: {insightsProvider.toUpperCase()}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <p className="text-xs font-semibold text-foreground">Recommended Target Roles</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {insights.targetRoles.map((role) => (
                    <Badge key={role} variant="default">
                      {role}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground">Skill Gaps to Close</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {insights.skillGaps.length > 0 ? (
                    insights.skillGaps.map((gap) => (
                      <Badge key={gap} variant="warning">
                        {gap}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">No major gaps flagged</span>
                  )}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground">Action Plan</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                  {insights.actionPlan.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ul>
              </div>
            </div>

            {insights.jobRecommendations.length > 0 && (
              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-xs font-semibold text-foreground">Recommended Jobs</p>
                <div className="grid gap-3 md:grid-cols-2">
                  {insights.jobRecommendations.map((rec) => (
                    <div
                      key={rec.jobId}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {rec.title || "Recommended Role"}
                            {rec.company ? ` — ${rec.company}` : ""}
                          </span>
                          <Badge variant={rec.priority === "HIGH" ? "success" : "outline"}>
                            {rec.priority}
                          </Badge>
                        </div>
                        <p className="mt-1 text-muted-foreground">{rec.fitReason}</p>
                      </div>
                      <Button size="sm" variant="outline" asChild className="w-fit">
                        <Link href={`/dashboard/one-click-apply?jobId=${rec.jobId}`}>
                          <Zap className="h-3.5 w-3.5" /> Prepare Application
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {match && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Overall Compatibility: {match.overallScore}%</CardTitle>
                  <CardDescription>{match.explanation}</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  {matchProvider && (
                    <Badge variant={matchProvider === "deterministic" ? "warning" : "success"}>
                      {matchProvider.toUpperCase()}
                    </Badge>
                  )}
                  <Badge variant={match.overallScore >= 75 ? "success" : "default"}>
                    {match.overallScore}%
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: "Technical Skills (40%)", value: match.technicalSkillScore },
                { label: "Experience (25%)", value: match.experienceScore },
                { label: "Education (15%)", value: match.educationScore },
                { label: "Projects (10%)", value: match.projectScore },
                { label: "Keywords (10%)", value: match.keywordScore },
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="font-semibold">{item.value}%</span>
                  </div>
                  <Progress value={item.value} />
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Matched &amp; Missing Skills</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Matched Skills
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {match.matchedSkills.length > 0 ? (
                      match.matchedSkills.map((s) => (
                        <Badge key={s} variant="success">
                          {s}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">None matched yet</span>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    Missing Skills
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {match.missingSkills.length > 0 ? (
                      match.missingSkills.map((s) => (
                        <Badge key={s} variant="warning">
                          {s}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">No missing skills detected</span>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Gaps &amp; Suggested Learning Areas</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  {match.gaps.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                  {match.learningAreas.map((l, i) => (
                    <li key={`learn-${i}`}>{l}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
