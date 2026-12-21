"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { Loader2, MessageSquareText, Send } from "lucide-react";

interface InterviewQuestionItem {
  id: string;
  category: string;
  question: string;
  framework: string | null;
  sampleAnswer: string | null;
  userAnswer: string | null;
  aiFeedback: string | null;
  score: number | null;
  isPracticed: boolean;
}

interface InterviewSessionItem {
  id: string;
  title: string;
  interviewType: string;
  progressPct: number;
  questions: InterviewQuestionItem[];
}

export default function InterviewsPage() {
  const { toast } = useToast();
  const [sessions, setSessions] = useState<InterviewSessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [roleTitle, setRoleTitle] = useState("");
  const [company, setCompany] = useState("");
  const [interviewType, setInterviewType] = useState("MIXED");
  const [jobDescription, setJobDescription] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
  const [consentRequired, setConsentRequired] = useState(false);
  const [creating, setCreating] = useState(false);

  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const res = await fetch("/api/interviews");
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions ?? []);
      }
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const createSession = async (localOnly = false) => {
    setCreating(true);
    setErrorMsg(null);
    setFallbackNotice(null);
    setConsentRequired(false);
    try {
      const res = await fetch("/api/interviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleTitle, company, interviewType, jobDescription, localOnly }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 && data.code === "AI_CONSENT_REQUIRED") {
          setConsentRequired(true);
        }
        setErrorMsg(data.error || "Could not create interview session.");
        toast({ title: "Could not create session", description: data.error, variant: "error" });
        return;
      }
      setProviderUsed(data.provider ?? null);
      setFallbackNotice(data.isFallback ? data.notice ?? "Generated from a structured role template." : null);
      toast({
        title: data.isFallback ? "Interview prep session ready (template fallback)" : "Interview prep session ready!",
        description: data.isFallback ? data.notice : undefined,
        variant: data.isFallback ? "default" : "success",
      });
      setRoleTitle("");
      setCompany("");
      setJobDescription("");
      await loadSessions();
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    await createSession(false);
  };

  const handleFeedback = async (questionId: string) => {
    const answer = draftAnswers[questionId]?.trim();
    if (!answer) return;
    setSubmittingId(questionId);
    try {
      const res = await fetch("/api/interviews/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId, userAnswer: answer }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Feedback failed", description: data.error, variant: "error" });
        return;
      }
      setProviderUsed(data.provider ?? null);
      setFallbackNotice(data.isFallback ? data.notice ?? "Evaluated with a structured rubric." : null);
      toast({
        title: data.isFallback ? "Structured rubric feedback ready (fallback)" : "AI feedback received!",
        description: data.isFallback ? data.notice : undefined,
        variant: data.isFallback ? "default" : "success",
      });
      await loadSessions();
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title="Interview Preparation"
        description="Practice role-specific technical, behavioral, HR, and project questions with AI-generated sample frameworks and answer feedback."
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
            details to Google Gemini, or generate locally without external AI.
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
                await createSession(false);
              }}
            >
              Accept &amp; Retry with Gemini
            </Button>
            <Button size="sm" variant="outline" onClick={() => createSession(true)}>
              Generate Locally (No External AI)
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
          <CardTitle>Start Mock Interview Session</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateSession} className="space-y-3">
            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                required
                placeholder="Role Title (e.g. Backend Engineer)"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
              />
              <Input
                placeholder="Company (optional)"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
              <Select
                value={interviewType}
                onChange={(e) => setInterviewType(e.target.value)}
                options={[
                  { value: "MIXED", label: "Mixed (All Categories)" },
                  { value: "TECHNICAL", label: "Technical" },
                  { value: "BEHAVIORAL", label: "Behavioral" },
                  { value: "HR", label: "HR Screening" },
                  { value: "PROJECT_DEEP_DIVE", label: "Project Deep-Dive" },
                ]}
              />
            </div>
            <Textarea
              placeholder="Paste job description for tailored questions (optional)..."
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
            />
            <Button type="submit" disabled={creating} aria-busy={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquareText className="h-4 w-4" />}
              {creating ? "Generating Questions..." : "Generate Mock Interview"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {loadingSessions ? (
        <Skeleton className="h-48 w-full" />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<MessageSquareText className="h-5 w-5" />}
          title="No interview prep sessions yet"
          description="Enter a target role above to generate role-specific mock questions and answer frameworks."
        />
      ) : (
        sessions.map((session) => (
        <Card key={session.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{session.title}</CardTitle>
                <CardDescription>Type: {session.interviewType}</CardDescription>
              </div>
              <Badge>{session.progressPct}% Practiced</Badge>
            </div>
            <Progress value={session.progressPct} className="mt-2" />
          </CardHeader>
          <CardContent className="space-y-4">
            {session.questions.map((q) => (
              <div key={q.id} className="space-y-2 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="outline">{q.category}</Badge>
                  {q.score !== null && <Badge variant="success">Score: {q.score}/10</Badge>}
                </div>
                <p className="text-sm font-semibold">{q.question}</p>
                {q.framework && (
                  <p className="text-xs text-muted-foreground">
                    <strong>Framework:</strong> {q.framework}
                  </p>
                )}
                {q.sampleAnswer && (
                  <details className="rounded-lg bg-muted/50 p-2.5 text-xs">
                    <summary className="cursor-pointer font-medium">
                      AI-Generated Sample Answer (Reference Only)
                    </summary>
                    <p className="mt-2 text-muted-foreground">{q.sampleAnswer}</p>
                  </details>
                )}

                <Textarea
                  placeholder="Write your practice answer here..."
                  value={draftAnswers[q.id] ?? q.userAnswer ?? ""}
                  onChange={(e) =>
                    setDraftAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                />
                <Button
                  size="sm"
                  disabled={submittingId === q.id}
                  onClick={() => handleFeedback(q.id)}
                >
                  <Send className="h-3.5 w-3.5" />
                  {submittingId === q.id ? "Evaluating..." : "Get AI Feedback"}
                </Button>

                {q.aiFeedback && (
                  <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 text-xs">
                    <p className="font-semibold">AI Feedback</p>
                    <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{q.aiFeedback}</p>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
        ))
      )}
    </div>
  );
}
