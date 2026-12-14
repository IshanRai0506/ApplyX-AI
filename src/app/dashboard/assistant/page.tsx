"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { Copy, Wand2 } from "lucide-react";

const PRESET_QUESTIONS = [
  "Tell us about yourself.",
  "Why do you want to join our company?",
  "Why are you suitable for this role?",
  "Describe a challenging project you worked on.",
  "What are your key strengths?",
  "What are your career goals?",
];

export default function AssistantPage() {
  const { toast } = useToast();
  const [question, setQuestion] = useState(PRESET_QUESTIONS[0] ?? "");
  const [tone, setTone] = useState("PROFESSIONAL");
  const [answer, setAnswer] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
  const [consentRequired, setConsentRequired] = useState(false);
  const [loading, setLoading] = useState(false);

  const runAction = async (action: "GENERATE" | "SHORTEN" | "EXPAND", localOnly = false) => {
    setLoading(true);
    setErrorMsg(null);
    setFallbackNotice(null);
    setConsentRequired(false);
    try {
      const res = await fetch("/api/ai/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          tone,
          action,
          existingAnswer: answer || undefined,
          localOnly,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 && data.code === "AI_CONSENT_REQUIRED") {
          setConsentRequired(true);
        }
        setErrorMsg(data.error || "Assistant request failed.");
        toast({ title: "Assistant failed", description: data.error, variant: "error" });
        return;
      }
      setAnswer(data.answerRecord?.answer ?? "");
      setProviderUsed(data.provider ?? null);
      setFallbackNotice(data.isFallback ? data.notice ?? "Drafted from your saved profile." : null);
      toast({
        title: data.isFallback ? "Profile-grounded draft ready (fallback)" : "Response ready",
        description: data.isFallback ? data.notice : undefined,
        variant: data.isFallback ? "default" : "success",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Application Question Assistant</h1>
        <p className="text-sm text-muted-foreground">
          Prepare grounded answers to common application questions with tone and length controls.
        </p>
      </div>

      {fallbackNotice && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          {fallbackNotice}
        </div>
      )}
      {consentRequired && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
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
                await runAction("GENERATE", false);
              }}
            >
              Accept &amp; Retry with Gemini
            </Button>
            <Button size="sm" variant="outline" onClick={() => runAction("GENERATE", true)}>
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
          <CardTitle>Question &amp; Controls</CardTitle>
          <CardDescription>Pick a common prompt or type any application question.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {PRESET_QUESTIONS.map((q) => (
              <Button
                key={q}
                type="button"
                size="sm"
                variant={question === q ? "default" : "outline"}
                onClick={() => setQuestion(q)}
              >
                {q}
              </Button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              className="sm:col-span-2"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Enter application question..."
            />
            <Select
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              options={[
                { value: "PROFESSIONAL", label: "Professional" },
                { value: "CONCISE", label: "Concise" },
                { value: "DETAILED", label: "Detailed" },
                { value: "CONFIDENT", label: "Confident" },
              ]}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button disabled={loading} onClick={() => runAction("GENERATE")}>
              <Wand2 className="h-4 w-4" /> {loading ? "Working..." : "Generate Answer"}
            </Button>
            {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}

          {answer && (
              <>
                <Button variant="outline" disabled={loading} onClick={() => runAction("SHORTEN")}>
                  Shorten
                </Button>
                <Button variant="outline" disabled={loading} onClick={() => runAction("EXPAND")}>
                  Expand
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    navigator.clipboard.writeText(answer);
                    toast({ title: "Copied to clipboard", variant: "success" });
                  }}
                >
                  <Copy className="h-4 w-4" /> Copy
                </Button>
              </>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}

          {answer && (
            <Textarea
              className="min-h-[180px]"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
