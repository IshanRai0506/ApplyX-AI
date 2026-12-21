import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";
import {
  BarChart3,
  Briefcase,
  FileText,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Explore ApplyX AI features: One-Click Apply preparation, factual AI Resume Builder, Intelligent Job Matching, Cover Letters, Tracker, and Interview Prep.",
};

const FEATURES = [
  {
    icon: Zap,
    title: "One-Click Apply Preparation Engine",
    detail:
      "Select any job and generate a complete application pack: tailored resume, cover letter, prepared answers, readiness check, copy-ready fields, and official application link.",
  },
  {
    icon: FileText,
    title: "4-Template AI Resume Builder & Exporter",
    detail:
      "Choose between ATS Minimal, Modern Professional, Software Engineer, and Graduate/Fresher templates. Edit sections and export clean PDF or DOCX files.",
  },
  {
    icon: Target,
    title: "Explainable Job Compatibility Matching",
    detail:
      "Transparently scores technical skills, experience, education, projects, and keywords—never claiming to be a proprietary employer ATS score.",
  },
  {
    icon: Sparkles,
    title: "Grounded Cover Letter & Answer Assistant",
    detail:
      "Draft tailored cover letters and responses to common application questions with tone, length, and factual grounding controls.",
  },
  {
    icon: Briefcase,
    title: "Job Discovery & JD Analyzer",
    detail:
      "Search and filter opportunities or paste any job description to extract required skills, responsibilities, keywords, and potential gaps.",
  },
  {
    icon: BarChart3,
    title: "Application Tracker & Analytics",
    detail:
      "Track every application stage from Saved to Submitted, Assessment, Interview, and Offer with notes, reminders, and conversion metrics.",
  },
  {
    icon: MessageSquareText,
    title: "AI Interview Preparation",
    detail:
      "Generate technical, HR, behavioral, and project-based mock questions with structured answer frameworks and AI feedback.",
  },
  {
    icon: ShieldCheck,
    title: "Security & Data Isolation",
    detail:
      "Protected by Supabase Auth, PostgreSQL Row-Level Security, private storage buckets, rate limiting, and full data export/deletion.",
  },
];

export default function FeaturesPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <PageEnter className="mx-auto max-w-2xl text-center">
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            Platform Overview
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Platform Features</h1>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            Every tool in ApplyX AI is engineered to eliminate repetitive application work while
            keeping your facts accurate and your submissions under your control.
          </p>
        </PageEnter>

        <StaggerGroup className="mt-12 grid gap-6 md:grid-cols-2">
          {FEATURES.map((f) => (
            <Card
              key={f.title}
              data-motion-item
              className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
            >
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <f.icon className="h-5 w-5" />
                </div>
                <CardTitle>{f.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-muted-foreground">{f.detail}</p>
              </CardContent>
            </Card>
          ))}
        </StaggerGroup>

        <div className="mt-12 flex flex-wrap items-center justify-center gap-3">
          <Button size="lg" asChild>
            <Link href="/register">Get Started Free</Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/how-it-works">See How It Works</Link>
          </Button>
        </div>
      </main>
      <Footer />
    </div>
  );
}
