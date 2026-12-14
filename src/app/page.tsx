import Link from "next/link";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  FileText,
  Lock,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const CORE_FEATURES = [
  {
    icon: Zap,
    title: "One-Click Apply",
    description:
      "Prepare a complete, reviewable application pack—tailored resume, cover letter, and grounded answers—in one workflow with explicit user approval.",
  },
  {
    icon: FileText,
    title: "AI Resume Builder",
    description:
      "Tailor your verified profile to any job description across 4 ATS-friendly templates with PDF & DOCX export—without ever fabricating experience.",
  },
  {
    icon: Target,
    title: "Intelligent Job Matching",
    description:
      "Transparent, weighted compatibility scoring across skills, experience, education, projects, and keywords with clear gap explanations.",
  },
  {
    icon: Sparkles,
    title: "AI Cover Letter Generator",
    description:
      "Draft role-aligned cover letters strictly grounded in your verified projects, skills, and work history.",
  },
  {
    icon: Briefcase,
    title: "Job Discovery",
    description:
      "Search, filter, save, or import job descriptions for internships, graduate roles, and full-time positions while keeping original application links.",
  },
  {
    icon: BarChart3,
    title: "Application Tracker",
    description:
      "Track every application from Saved to Interview and Offer with notes, reminders, timelines, and real conversion analytics.",
  },
  {
    icon: MessageSquareText,
    title: "Interview Preparation",
    description:
      "Practice technical, behavioral, HR, and project deep-dive questions tailored to your target role with structured AI feedback.",
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Upload your resume",
    detail: "Upload PDF or DOCX into private storage, review extracted fields, and verify your master profile.",
  },
  {
    step: "02",
    title: "Discover relevant jobs",
    detail: "Filter opportunities by role, location, remote mode, and skills, or paste any job URL/description.",
  },
  {
    step: "03",
    title: "Analyze your compatibility",
    detail: "Inspect required skills, missing keywords, and an explainable weighted match breakdown.",
  },
  {
    step: "04",
    title: "Generate tailored applications",
    detail: "Create job-specific resumes, cover letters, and application answers grounded in your real facts.",
  },
  {
    step: "05",
    title: "Apply through supported workflows",
    detail: "Review your complete application pack, open the official application link, and confirm submission.",
  },
  {
    step: "06",
    title: "Track your progress",
    detail: "Monitor statuses, recruiter details, interview dates, reminders, and conversion metrics.",
  },
];

export default async function HomePage() {
  let isAuthenticated = false;
  try {
    const cookieStore = await cookies();
    const hasAuthCookie = cookieStore.getAll().some((c) => c.name.startsWith("sb-"));
    if (hasAuthCookie) {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        isAuthenticated = Boolean(user);
      }
    }
  } catch {
    isAuthenticated = false;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar initialAuthenticated={isAuthenticated} />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-border/60 bg-gradient-to-b from-indigo-50/60 via-background to-background py-16 dark:from-indigo-950/25 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <Badge variant="accent" className="mb-4 px-3 py-1">
                Your AI-Powered Career Copilot
              </Badge>
              <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                Apply Smarter.{" "}
                <span className="bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent dark:from-indigo-400 dark:to-blue-400">
                  Get Hired Faster.
                </span>
              </h1>
              <p className="mt-5 text-base text-muted-foreground sm:text-lg">
                ApplyX AI centralizes your entire job search—from resume parsing and explainable job
                matching to One-Click Apply preparation, application tracking, and interview prep.
                Built for factual accuracy and user-approved submissions.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                {isAuthenticated ? (
                  <Button size="lg" asChild>
                    <Link href="/dashboard">
                      Dashboard <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                ) : (
                  <Button size="lg" asChild>
                    <Link href="/register">
                      Get Started Free <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                )}
                <Button size="lg" variant="outline" asChild>
                  <Link href="/features">Explore Features</Link>
                </Button>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Zero fabricated experience
                </span>
                <span className="flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Private RLS-isolated data
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Explicit approval before submission
                </span>
              </div>
            </div>

            {/* Genuine Product Dashboard Preview */}
            <div className="mx-auto mt-14 max-w-5xl rounded-2xl border border-border bg-card p-3 shadow-xl sm:p-5">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs font-medium text-muted-foreground">
                    ApplyX AI — One-Click Apply Workspace
                  </span>
                </div>
                <Badge variant="success">Ready for Review</Badge>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-border bg-background p-4">
                  <p className="text-xs font-medium text-muted-foreground">Target Role</p>
                  <p className="mt-1 font-semibold">Full-Stack Software Engineer</p>
                  <p className="text-xs text-muted-foreground">Remote • Full-Time</p>
                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span>Compatibility Match</span>
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                        86%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full w-[86%] rounded-full bg-gradient-to-r from-indigo-600 to-blue-600" />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Weighted across skills, experience, education &amp; projects
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-background p-4">
                  <p className="text-xs font-medium text-muted-foreground">
                    Application Readiness Check
                  </p>
                  <ul className="mt-3 space-y-2 text-xs">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Verified Candidate Profile</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Tailored Resume (ATS Minimal)</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Grounded Cover Letter</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>3/3 Application Answers Ready</span>
                    </li>
                  </ul>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-border bg-background p-4">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Human-in-the-Loop</p>
                    <p className="mt-1 text-sm font-semibold">Final Approval Gate</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Review every generated document, open the official job link, and confirm
                      submission only when complete.
                    </p>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" className="w-full" asChild>
                      <Link href="/register">Try One-Click Apply</Link>
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Features */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Everything you need to run a disciplined job search
              </h2>
              <p className="mt-3 text-muted-foreground">
                Seven integrated modules built around one verified source of truth—your candidate
                profile.
              </p>
            </div>

            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {CORE_FEATURES.map((feature) => (
                <Card key={feature.title} className="transition-shadow hover:shadow-md">
                  <CardHeader>
                    <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                      <feature.icon className="h-5 w-5" />
                    </div>
                    <CardTitle>{feature.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">{feature.description}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="border-y border-border/60 bg-muted/40 py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">How ApplyX AI works</h2>
              <p className="mt-3 text-muted-foreground">
                A structured 6-step workflow that saves hours of repetitive work while keeping you in
                full control.
              </p>
            </div>

            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-border bg-card p-6 shadow-xs"
                >
                  <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    STEP {item.step}
                  </span>
                  <h3 className="mt-2 text-base font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Comparison Section */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Built for trust, not spam
              </h2>
              <p className="mt-3 text-muted-foreground">
                How ApplyX AI compares to generic auto-apply bots and manual spreadsheets.
              </p>
            </div>

            <div className="mt-10 overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/50">
                  <tr>
                    <th className="p-4 font-semibold">Capability</th>
                    <th className="p-4 font-semibold text-indigo-600 dark:text-indigo-400">
                      ApplyX AI
                    </th>
                    <th className="p-4 font-semibold text-muted-foreground">Manual Spreadsheets</th>
                    <th className="p-4 font-semibold text-muted-foreground">Mass Auto-Apply Bots</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="p-4 font-medium">Factual Accuracy</td>
                    <td className="p-4">Verified profile only; never invents metrics</td>
                    <td className="p-4">Manual</td>
                    <td className="p-4">Often hallucinates skills</td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium">Submission Control</td>
                    <td className="p-4">Explicit user review &amp; confirmation</td>
                    <td className="p-4">Manual</td>
                    <td className="p-4">Unreviewed bulk spam</td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium">Explainable Job Matching</td>
                    <td className="p-4">Transparent weighted skill/gap report</td>
                    <td className="p-4">None</td>
                    <td className="p-4">Opaque black-box score</td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium">Data Privacy</td>
                    <td className="p-4">Row-Level Security &amp; private buckets</td>
                    <td className="p-4">Local file</td>
                    <td className="p-4">Varies</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-border bg-gradient-to-r from-indigo-600 to-blue-600 py-16 text-white">
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Ready to streamline your next job search?
            </h2>
            <p className="mt-3 text-indigo-100">
              Create your free ApplyX AI account, upload your resume, and prepare your first
              tailored application pack in minutes.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Button size="lg" variant="secondary" asChild>
                <Link href="/register">Get Started Free</Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="border-white/30 bg-transparent text-white hover:bg-white/10"
                asChild
              >
                <Link href="/pricing">View Pricing</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
