import type { Metadata } from "next";
import { CheckCircle2, Eye, Lock, ShieldCheck } from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";

export const metadata: Metadata = {
  title: "About",
  description: "About ApplyX AI and our commitment to factual, transparent, user-approved career tools.",
};

const PRINCIPLES = [
  {
    icon: ShieldCheck,
    title: "Factual Accuracy",
    description: "Every tailored resume, cover letter, and answer is grounded solely in your verified profile.",
  },
  {
    icon: Lock,
    title: "User Privacy",
    description: "Row-Level Security, private resume storage, and full data export or deletion at any time.",
  },
  {
    icon: Eye,
    title: "Explainable Matching",
    description: "Transparent weighted scoring across skills, experience, education, projects, and keywords.",
  },
  {
    icon: CheckCircle2,
    title: "Explicit Approval",
    description: "Human-in-the-loop review before you open any external link or confirm submission.",
  },
];

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <PageEnter>
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            Our Mission
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">About ApplyX AI</h1>
          <div className="mt-6 space-y-4 leading-relaxed text-muted-foreground">
            <p>
              ApplyX AI was built to solve a practical problem every job seeker faces: applying to
              relevant roles takes hours of repetitive formatting, tailoring, and tracking—while
              automated spam tools risk your reputation by fabricating skills or submitting unreviewed
              forms.
            </p>
            <p>
              Our philosophy is built on four non-negotiable principles: factual accuracy, user
              privacy, explainable matching, and explicit user approval before any external submission.
            </p>
            <p>
              Whether you are a college student applying for internships, a recent graduate, or an
              experienced engineer, ApplyX AI keeps your verified profile at the center of every
              tailored resume, cover letter, and interview prep session.
            </p>
          </div>
        </PageEnter>

        <StaggerGroup className="mt-12 grid gap-6 sm:grid-cols-2">
          {PRINCIPLES.map((principle) => (
            <Card key={principle.title} data-motion-item>
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <principle.icon className="h-5 w-5" />
                </div>
                <CardTitle>{principle.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {principle.description}
                </p>
              </CardContent>
            </Card>
          ))}
        </StaggerGroup>
      </main>
      <Footer />
    </div>
  );
}
