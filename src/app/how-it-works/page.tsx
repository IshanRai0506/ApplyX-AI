import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";

export const metadata: Metadata = {
  title: "How It Works",
  description:
    "Learn how ApplyX AI takes you from resume upload and job analysis to One-Click Apply preparation and interview readiness.",
};

const STEPS = [
  {
    num: "1",
    title: "Upload and verify your resume",
    body: "Upload a PDF or DOCX resume to private storage. ApplyX AI extracts structured sections and lets you review, edit, and approve every detail before saving to your master profile.",
  },
  {
    num: "2",
    title: "Discover or import target jobs",
    body: "Browse opportunities by role, location, remote mode, and skills, or paste any job description and official URL directly into the Job Analyzer.",
  },
  {
    num: "3",
    title: "Review explainable job compatibility",
    body: "See exactly how your verified profile aligns across technical skills, experience, education, projects, and keywords—plus actionable learning areas.",
  },
  {
    num: "4",
    title: "Prepare your One-Click Apply pack",
    body: "Generate a job-tailored resume, cover letter, and grounded answers to common application questions, validated by our Application Readiness Checker.",
  },
  {
    num: "5",
    title: "Review, apply externally, and confirm",
    body: "Inspect every document, copy prepared answers or download PDF/DOCX files, submit on the official application page, and confirm submission honestly.",
  },
  {
    num: "6",
    title: "Track progress and prepare for interviews",
    body: "Manage follow-ups, recruiter contacts, and interview prep sessions in one unified workspace.",
  },
];

export default function HowItWorksPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <PageEnter className="text-center sm:text-left">
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            6-Step Workflow
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">How ApplyX AI Works</h1>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            A transparent, human-in-the-loop workflow from initial profile setup to offer tracking.
          </p>
        </PageEnter>

        <StaggerGroup className="mt-10">
          <ol className="space-y-4">
            {STEPS.map((s) => (
              <li
                key={s.num}
                data-motion-item
                className="flex gap-4 rounded-xl border border-border bg-card p-6 shadow-xs transition-all duration-200 hover:border-primary/30 hover:shadow-md"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-blue-600 text-sm font-bold tabular-nums text-white shadow-xs">
                  {s.num}
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{s.title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </StaggerGroup>

        <div className="mt-10 flex flex-wrap gap-3">
          <Button size="lg" asChild>
            <Link href="/register">Create Free Account</Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/features">Explore All Features</Link>
          </Button>
        </div>
      </main>
      <Footer />
    </div>
  );
}
