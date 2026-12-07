import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";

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
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-4xl font-bold tracking-tight">How ApplyX AI Works</h1>
        <p className="mt-3 text-muted-foreground">
          A transparent, human-in-the-loop workflow from initial profile setup to offer tracking.
        </p>

        <ol className="mt-10 space-y-6">
          {STEPS.map((s) => (
            <li key={s.num} className="flex gap-4 rounded-xl border border-border bg-card p-6">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
                {s.num}
              </span>
              <div>
                <h2 className="text-lg font-semibold">{s.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-10 flex gap-3">
          <Button asChild>
            <Link href="/register">Create Free Account</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/features">Explore All Features</Link>
          </Button>
        </div>
      </main>
      <Footer />
    </div>
  );
}
