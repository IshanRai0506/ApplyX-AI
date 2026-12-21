"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { FileSearch, Loader2 } from "lucide-react";

interface AnalysisResult {
  extractedTitle: string;
  extractedCompany?: string | null;
  experienceRequirements?: string | null;
  educationRequirements?: string | null;
  technicalSkills: string[];
  softSkills: string[];
  requiredQualifications: string[];
  preferredQualifications: string[];
  responsibilities: string[];
  keywords: string[];
}

export default function AnalyzerPage() {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [applicationUrl, setApplicationUrl] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFallbackNotice(null);
    setProviderUsed(null);
    try {
      const res = await fetch("/api/jobs/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, company, applicationUrl, description }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Analysis failed", description: data.error, variant: "error" });
        return;
      }
      setAnalysis(data.analysis);
      setProviderUsed(data.provider ?? null);
      setFallbackNotice(data.isFallback ? data.notice ?? "Used deterministic keyword extraction." : null);
      toast({
        title: data.isFallback ? "Job description analyzed (deterministic fallback)" : "Job description analyzed & saved!",
        description: data.isFallback ? data.notice : undefined,
        variant: data.isFallback ? "default" : "success",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="AI Job Description Analyzer"
        description="Paste any job description to extract structured requirements, core skills, and keywords."
      />
      </PageEnter>

      <AiConsentBanner />

      {fallbackNotice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          {fallbackNotice}
        </div>
      )}
      {providerUsed && (
        <div className="text-xs text-muted-foreground">
          Source: <span className="font-medium uppercase">{providerUsed}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Paste Job Description</CardTitle>
          <CardDescription>
            Analyzed jobs are automatically saved to your workspace for matching and One-Click Apply.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAnalyze} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                placeholder="Job Title (optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Input
                placeholder="Company (optional)"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
              <Input
                placeholder="Application URL (optional)"
                value={applicationUrl}
                onChange={(e) => setApplicationUrl(e.target.value)}
              />
            </div>
            <Textarea
              required
              minLength={30}
              className="min-h-[160px]"
              placeholder="Paste the full job description text..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Button type="submit" disabled={loading} aria-busy={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
              {loading ? "Analyzing..." : "Analyze Job Description"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {analysis && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{analysis.extractedTitle}</CardTitle>
              <CardDescription>{analysis.extractedCompany ?? "Extracted Overview"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <p className="font-medium">Technical Skills</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {analysis.technicalSkills.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-medium">Keywords</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {analysis.keywords.map((k) => (
                    <Badge key={k} variant="outline">
                      {k}
                    </Badge>
                  ))}
                </div>
              </div>
              {analysis.experienceRequirements && (
                <div>
                  <p className="font-medium">Experience Expectation</p>
                  <p className="text-muted-foreground">{analysis.experienceRequirements}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Qualifications &amp; Responsibilities</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <p className="font-medium">Required Qualifications</p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
                  {analysis.requiredQualifications.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-medium">Responsibilities</p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
                  {analysis.responsibilities.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
