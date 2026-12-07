import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";

export const metadata: Metadata = {
  title: "About",
  description: "About ApplyX AI and our commitment to factual, transparent, user-approved career tools.",
};

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-4xl font-bold tracking-tight">About ApplyX AI</h1>
        <div className="mt-6 space-y-4 text-muted-foreground">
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
      </main>
      <Footer />
    </div>
  );
}
