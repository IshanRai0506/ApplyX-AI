"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { Target, Zap } from "lucide-react";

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
  const [loading, setLoading] = useState(false);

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
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Intelligent Job Matching</h1>
        <p className="text-sm text-muted-foreground">
          Transparent weighted compatibility breakdown comparing your verified profile with any job.
        </p>
      </div>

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
          <Button onClick={handleCalculate} disabled={loading || !selectedJobId}>
            <Target className="h-4 w-4" /> {loading ? "Calculating..." : "Analyze Compatibility"}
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

      {match && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Overall Compatibility: {match.overallScore}%</CardTitle>
                  <CardDescription>{match.explanation}</CardDescription>
                </div>
                <Badge variant={match.overallScore >= 75 ? "success" : "default"}>
                  {match.overallScore}%
                </Badge>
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
