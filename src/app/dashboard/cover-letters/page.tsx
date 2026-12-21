"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { Copy, FileText, Loader2 } from "lucide-react";

interface CoverLetterItem {
  id: string;
  title: string;
  company: string;
  roleTitle: string;
  content: string;
  tone: string;
}

export default function CoverLettersPage() {
  const { toast } = useToast();
  const [letters, setLetters] = useState<CoverLetterItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [tone, setTone] = useState("PROFESSIONAL");
  const [jobDescription, setJobDescription] = useState("");
  const [userInstructions, setUserInstructions] = useState("");
  const [loading, setLoading] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
  const [consentRequired, setConsentRequired] = useState(false);

  const loadLetters = async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/ai/cover-letter");
      if (res.ok) {
        const data = await res.json();
        setLetters(data.coverLetters ?? []);
      }
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadLetters();
  }, []);

  const generateLetter = async (localOnly = false) => {
    setLoading(true);
    setFallbackNotice(null);
    setConsentRequired(false);
    try {
      const res = await fetch("/api/ai/cover-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company,
          roleTitle,
          tone,
          jobDescription,
          userInstructions,
          localOnly,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 && data.code === "AI_CONSENT_REQUIRED") {
          setConsentRequired(true);
        }
        toast({ title: "Generation failed", description: data.error, variant: "error" });
        return;
      }
      setProviderUsed(data.provider ?? null);
      setFallbackNotice(data.isFallback ? data.notice ?? "Drafted from your saved profile." : null);
      toast({
        title: data.isFallback ? "Profile-grounded draft ready (fallback)" : "Cover letter generated!",
        description: data.isFallback ? data.notice : undefined,
        variant: data.isFallback ? "default" : "success",
      });
      await loadLetters();
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await generateLetter(false);
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="AI Cover Letter Generator"
        description="Generate tailored cover letters grounded in your verified projects, skills, and experience."
      />
      </PageEnter>

      {fallbackNotice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          {fallbackNotice}
        </div>
      )}
      {consentRequired && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-900 dark:text-indigo-200">
          <span>
            Accept <strong>External AI Processing Consent</strong> to send PII-redacted career
            details to Google Gemini, or draft locally without external AI.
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
                await generateLetter(false);
              }}
            >
              Accept &amp; Retry with Gemini
            </Button>
            <Button size="sm" variant="outline" onClick={() => generateLetter(true)}>
              Draft Locally (No External AI)
            </Button>
          </div>
        </div>
      )}
      {providerUsed && (
        <div className="text-xs text-muted-foreground">
          Source: <span className="font-medium uppercase">{providerUsed}</span>
        </div>
      )}

      <AiConsentBanner />

      <Card>
        <CardHeader>
          <CardTitle>Generate Cover Letter</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleGenerate} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                required
                placeholder="Company Name"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
              <Input
                required
                placeholder="Role Title"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
              />
              <Select
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                options={[
                  { value: "PROFESSIONAL", label: "Tone: Professional" },
                  { value: "ENTHUSIASTIC", label: "Tone: Enthusiastic" },
                  { value: "CONCISE", label: "Tone: Concise" },
                  { value: "TECHNICAL", label: "Tone: Technical" },
                ]}
              />
            </div>
            <Textarea
              placeholder="Paste job description (optional)..."
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
            />
            <Input
              placeholder="Custom instructions (e.g., highlight my distributed systems project)"
              value={userInstructions}
              onChange={(e) => setUserInstructions(e.target.value)}
            />
            <Button type="submit" disabled={loading} aria-busy={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
              {loading ? "Generating..." : "Generate Cover Letter"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {loadingList ? (
          <Skeleton className="h-36 w-full" />
        ) : letters.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="No cover letters generated yet"
            description="Enter a company and role above to draft a tailored, profile-grounded cover letter."
          />
        ) : (
          letters.map((l) => (
          <Card key={l.id}>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{l.title}</CardTitle>
                <CardDescription>Tone: {l.tone}</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(l.content);
                  toast({ title: "Copied to clipboard", variant: "success" });
                }}
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-muted-foreground">
                {l.content}
              </pre>
            </CardContent>
          </Card>
          ))
        )}
      </div>
    </div>
  );
}
