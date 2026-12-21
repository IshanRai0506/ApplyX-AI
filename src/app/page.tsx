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
import { PageEnter } from "@/components/motion/page-enter";
import { Reveal, StaggerGroup } from "@/components/motion/reveal";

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
        <section className="relative overflow-hidden border-b border-border/60 bg-background py-16 sm:py-24">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(79,70,229,0.11),transparent_70%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.18),transparent_70%)]"
          />
          <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <PageEnter className="mx-auto max-w-3xl text-center">
              <Badge variant="outline" className="mb-4 border-primary/30 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
                Your AI-Powered Career Copilot
              </Badge>
              <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                Apply Smarter.{" "}
                <span className="bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent dark:from-indigo-400 dark:to-blue-400">
                  Get Hired Faster.
                </span>
              </h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                ApplyX AI centralizes your job search across India and worldwide—from factual resume
                parsing and explainable job matching to One-Click Apply packs, application tracking,
                and interview prep.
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
              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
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
            </PageEnter>

            {/* Genuine Product Dashboard Preview */}
            <Reveal className="mx-auto mt-14 max-w-5xl rounded-2xl border border-border bg-card p-3 shadow-xl sm:p-5">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs font-medium text-muted-foreground">
                    ApplyX AI — One-Click Apply Workspace
                  </span>
                </div>
                <Badge variant="success" className="shrink-0 whitespace-nowrap">Ready for Review</Badge>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-border bg-background p-4">
                  <p className="text-xs font-medium text-muted-foreground">Target Role</p>
                  <p className="mt-1 font-semibold">Full-Stack Software Engineer</p>
                  <p className="text-xs text-muted-foreground">Remote • Full-Time</p>
                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span>Compatibility Match</span>
                      <span className="font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                        86%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full w-[86%] rounded-full bg-primary" />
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
            </Reveal>
          </div>
        </section>

        {/* Core Features */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Everything you need to run a disciplined job search
              </h2>
              <p className="mt-3 text-muted-foreground">
                Seven integrated modules built around one verified source of truth—your candidate
                profile.
              </p>
            </Reveal>

            <StaggerGroup className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {CORE_FEATURES.map((feature) => (
                <Card
                  key={feature.title}
                  data-motion-item
                  className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
                >
                  <CardHeader>
                    <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                      <feature.icon className="h-5 w-5" />
                    </div>
                    <CardTitle>{feature.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {feature.description}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </StaggerGroup>
          </div>
        </section>

        {/* How It Works */}
        <section className="border-y border-border/60 bg-muted/40 py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <Reveal className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">How ApplyX AI works</h2>
              <p className="mt-3 text-muted-foreground">
                A structured 6-step workflow that saves hours of repetitive work while keeping you in
                full control.
              </p>
            </Reveal>

            <StaggerGroup className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <div
                  key={item.step}
                  data-motion-item
                  className="rounded-xl border border-border bg-card p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
                >
                  <span className="font-mono text-xs font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                    STEP {item.step}
                  </span>
                  <h3 className="mt-2 text-base font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.detail}</p>
                </div>
              ))}
            </StaggerGroup>
          </div>
        </section>

        {/* Comparison Section */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <Reveal className="text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Built for trust, not spam
              </h2>
              <p className="mt-3 text-muted-foreground">
                How ApplyX AI compares to generic auto-apply bots and manual spreadsheets.
              </p>
            </Reveal>

            <Reveal className="mt-10 overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
              <table className="w-full min-w-[640px] text-left text-sm">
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
            </Reveal>
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-border bg-gradient-to-r from-indigo-600 to-blue-600 py-16 text-white sm:py-20">
          <Reveal className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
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
          </Reveal>
        </section>
      </main>

      <Footer />
    </div>
  );
}
