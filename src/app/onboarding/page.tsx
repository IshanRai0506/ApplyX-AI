"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { BrandMark } from "@/components/ui/brand-mark";
import { PageEnter } from "@/components/motion/page-enter";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, SkipForward } from "lucide-react";

const STEPS = [
  "Basic Info",
  "Links",
  "Education",
  "Experience / Internships",
  "Skills & Projects",
  "Career Preferences",
];

export default function OnboardingPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 0
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [headline, setHeadline] = useState("");
  const [summary, setSummary] = useState("");

  // Step 1
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");

  // Step 2
  const [institution, setInstitution] = useState("");
  const [degree, setDegree] = useState("");
  const [fieldOfStudy, setFieldOfStudy] = useState("");
  const [eduEnd, setEduEnd] = useState("");

  // Step 3
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [expHighlight, setExpHighlight] = useState("");

  // Step 4
  const [skillsCsv, setSkillsCsv] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectDesc, setProjectDesc] = useState("");

  // Step 5
  const [preferredTitles, setPreferredTitles] = useState("");
  const [preferredLocations, setPreferredLocations] = useState("");

  const progress = Math.round(((step + 1) / STEPS.length) * 100);

  const isValidOptionalUrl = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return true;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  };

  const validateCurrentStep = (): string | null => {
    if (step === 1) {
      if (!isValidOptionalUrl(linkedinUrl)) {
        return "Enter a valid LinkedIn URL starting with https:// or http://.";
      }
      if (!isValidOptionalUrl(githubUrl)) {
        return "Enter a valid GitHub URL starting with https:// or http://.";
      }
      if (!isValidOptionalUrl(portfolioUrl)) {
        return "Enter a valid Portfolio URL starting with https:// or http://.";
      }
    }
    if (step === 2 && ((institution.trim() && !degree.trim()) || (!institution.trim() && degree.trim()))) {
      return "Provide both Institution and Degree to save your education entry, or click Skip.";
    }
    if (step === 3 && ((company.trim() && !jobTitle.trim()) || (!company.trim() && jobTitle.trim()))) {
      return "Provide both Company and Role / Title to save your experience entry, or click Skip.";
    }
    if (step === 4 && projectDesc.trim() && !projectName.trim()) {
      return "Add a Featured Project Name to save your project description, or clear it.";
    }
    return null;
  };

  const handleSaveStep = async (skip = false) => {
    setStepError(null);
    if (!skip) {
      const validationMessage = validateCurrentStep();
      if (validationMessage) {
        setStepError(validationMessage);
        return;
      }
    }
    setSaving(true);
    try {
      if (!skip) {
        if (step === 0 || step === 1) {
          await fetch("/api/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(fullName ? { fullName } : {}),
              phone: phone || null,
              location: location || null,
              headline: headline || null,
              summary: summary || null,
              linkedinUrl: linkedinUrl || null,
              githubUrl: githubUrl || null,
              portfolioUrl: portfolioUrl || null,
              onboardingStep: step + 1,
            }),
          });
        } else if (step === 2 && institution && degree) {
          await fetch("/api/profile/sections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              section: "education",
              data: {
                institution,
                degree,
                fieldOfStudy: fieldOfStudy || null,
                endDate: eduEnd || null,
              },
            }),
          });
        } else if (step === 3 && company && jobTitle) {
          await fetch("/api/profile/sections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              section: "experience",
              data: {
                company,
                title: jobTitle,
                highlights: expHighlight ? [expHighlight] : [],
              },
            }),
          });
        } else if (step === 4) {
          const seenSkills = new Set<string>();
          const skills = skillsCsv
            .split(",")
            .map((s) => s.trim())
            .filter((name) => {
              if (!name) return false;
              const key = name.toLowerCase();
              if (seenSkills.has(key)) return false;
              seenSkills.add(key);
              return true;
            });
          const trimmedProjectName = projectName.trim();
          const trimmedProjectDesc = projectDesc.trim();

          if (skills.length > 0 || trimmedProjectName) {
            const res = await fetch("/api/profile/sections", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                section: "skills_and_project",
                data: {
                  skills: skills.map((name) => ({ name, category: "TECHNICAL" })),
                  project: trimmedProjectName
                    ? {
                        name: trimmedProjectName,
                        description: trimmedProjectDesc || null,
                      }
                    : null,
                },
              }),
            });
            if (!res.ok) {
              const payload = await res.json().catch(() => null);
              const description =
                typeof payload?.error === "string" && payload.error.trim()
                  ? payload.error
                  : "Please check your skills and project entries and try again.";
              toast({
                title: "Could not save skills & project",
                description,
                variant: "error",
              });
              return;
            }
          }
        } else if (step === 5) {
          await fetch("/api/profile/sections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              section: "preferences",
              data: {
                preferredTitles: preferredTitles
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
                preferredLocations: preferredLocations
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              },
            }),
          });
        }
      }

      if (step < STEPS.length - 1) {
        setStep((s) => s + 1);
      } else {
        await fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingCompleted: true }),
        });
        toast({ title: "Profile onboarding complete!", variant: "success" });
        router.push("/dashboard");
      }
    } catch {
      toast({ title: "Could not save step", variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-4 py-10 sm:py-12">
      <div className="mb-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold tracking-tight">
            <BrandMark size="sm" />
            <span className="text-sm text-foreground">ApplyX AI Setup</span>
          </div>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">
            Step {step + 1} of {STEPS.length} · {progress}%
          </span>
        </div>

        <Progress value={progress} aria-label={`Onboarding progress: ${progress}%`} />

        <nav aria-label="Onboarding steps" className="grid grid-cols-6 gap-1.5 sm:gap-2">
          {STEPS.map((label, index) => {
            const completed = index < step;
            const current = index === step;
            return (
              <button
                key={label}
                type="button"
                disabled={saving || index > step}
                aria-current={current ? "step" : undefined}
                aria-label={`Step ${index + 1}: ${label}`}
                title={label}
                onClick={() => {
                  setStepError(null);
                  setStep(index);
                }}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  current
                    ? "border-primary bg-primary/10 text-primary dark:bg-primary/20 dark:text-indigo-300"
                    : completed
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                    : "cursor-not-allowed border-border bg-muted/40 text-muted-foreground"
                )}
              >
                {completed ? (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <span className="tabular-nums">{index + 1}</span>
                )}
                <span className="hidden truncate sm:inline">{label.split(" ")[0]}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <PageEnter key={step}>
      <Card className="shadow-md">
        <CardHeader>
          <CardTitle className="text-xl">{STEPS[step]}</CardTitle>
          <CardDescription>
            Build your verified candidate profile. You can edit or skip optional sections anytime.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {stepError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{stepError}</span>
            </div>
          )}
          {step === 0 && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="fullName">Full Name</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Morgan"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone (optional)</Label>
                  <Input
                    id="phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 0100"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="location">Location</Label>
                  <Input
                    id="location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="San Francisco, CA"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="headline">Headline</Label>
                <Input
                  id="headline"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Full-Stack Software Engineer | React & TypeScript"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="summary">Professional Summary</Label>
                <Textarea
                  id="summary"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Brief factual summary of your background and strengths..."
                />
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="linkedin">LinkedIn URL</Label>
                <Input
                  id="linkedin"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://linkedin.com/in/yourhandle"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="github">GitHub URL</Label>
                <Input
                  id="github"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/yourhandle"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="portfolio">Portfolio URL</Label>
                <Input
                  id="portfolio"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  placeholder="https://yourportfolio.dev"
                />
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="inst">Institution</Label>
                <Input
                  id="inst"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="State University"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="deg">Degree</Label>
                  <Input
                    id="deg"
                    value={degree}
                    onChange={(e) => setDegree(e.target.value)}
                    placeholder="B.S."
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="field">Field of Study</Label>
                  <Input
                    id="field"
                    value={fieldOfStudy}
                    onChange={(e) => setFieldOfStudy(e.target.value)}
                    placeholder="Computer Science"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eduEnd">Graduation Year / Expected</Label>
                <Input
                  id="eduEnd"
                  value={eduEnd}
                  onChange={(e) => setEduEnd(e.target.value)}
                  placeholder="2026"
                />
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="comp">Company</Label>
                  <Input
                    id="comp"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Acme Corp"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jtitle">Role / Title</Label>
                  <Input
                    id="jtitle"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="Software Engineering Intern"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hl">Key Responsibility or Achievement</Label>
                <Textarea
                  id="hl"
                  value={expHighlight}
                  onChange={(e) => setExpHighlight(e.target.value)}
                  placeholder="Built TypeScript REST endpoints..."
                />
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="skills">Technical &amp; Soft Skills (comma-separated)</Label>
                <Input
                  id="skills"
                  value={skillsCsv}
                  onChange={(e) => setSkillsCsv(e.target.value)}
                  placeholder="TypeScript, React, Next.js, PostgreSQL, Python"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="proj">Featured Project Name (optional)</Label>
                <Input
                  id="proj"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Real-Time Analytics Pipeline"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pdesc">Project Description</Label>
                <Textarea
                  id="pdesc"
                  value={projectDesc}
                  onChange={(e) => setProjectDesc(e.target.value)}
                  placeholder="Describe what you built and the technologies used..."
                />
              </div>
            </>
          )}

          {step === 5 && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="ptitles">Preferred Job Titles (comma-separated)</Label>
                <Input
                  id="ptitles"
                  value={preferredTitles}
                  onChange={(e) => setPreferredTitles(e.target.value)}
                  placeholder="Software Engineer, Frontend Engineer, Full-Stack Developer"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ploc">Preferred Locations (comma-separated)</Label>
                <Input
                  id="ploc"
                  value={preferredLocations}
                  onChange={(e) => setPreferredLocations(e.target.value)}
                  placeholder="Remote, New York, San Francisco"
                />
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={step === 0 || saving}
              onClick={() => {
                setStepError(null);
                setStep((s) => Math.max(0, s - 1));
              }}
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </Button>

            <div className="flex gap-2">
              {step < STEPS.length - 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => handleSaveStep(true)}
                >
                  <SkipForward className="h-4 w-4" /> Skip
                </Button>
              )}
              <Button
                type="button"
                disabled={saving}
                aria-busy={saving}
                onClick={() => handleSaveStep(false)}
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : step === STEPS.length - 1 ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Complete Setup
                  </>
                ) : (
                  <>
                    Save &amp; Continue <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      </PageEnter>
    </main>
  );
}
