"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { Copy, FileText } from "lucide-react";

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
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [tone, setTone] = useState("PROFESSIONAL");
  const [jobDescription, setJobDescription] = useState("");
  const [userInstructions, setUserInstructions] = useState("");
  const [loading, setLoading] = useState(false);

  const loadLetters = async () => {
    const res = await fetch("/api/ai/cover-letter");
    if (res.ok) {
      const data = await res.json();
      setLetters(data.coverLetters ?? []);
    }
  };

  useEffect(() => {
    loadLetters();
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Generation failed", description: data.error, variant: "error" });
        return;
      }
      toast({ title: "Cover letter generated!", variant: "success" });
      await loadLetters();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">AI Cover Letter Generator</h1>
        <p className="text-sm text-muted-foreground">
          Generate tailored cover letters grounded in your verified projects, skills, and
          experience.
        </p>
      </div>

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
            <Button type="submit" disabled={loading}>
              <FileText className="h-4 w-4" />
              {loading ? "Generating..." : "Generate Cover Letter"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {letters.map((l) => (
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
              <pre className="whitespace-pre-wrap font-sans text-sm text-muted-foreground">
                {l.content}
              </pre>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
