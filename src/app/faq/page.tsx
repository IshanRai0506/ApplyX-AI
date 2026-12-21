import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";

export const metadata: Metadata = {
  title: "FAQ",
  description: "Frequently asked questions about ApplyX AI, One-Click Apply, privacy, and AI accuracy.",
};

const FAQS = [
  {
    q: "Does ApplyX AI ever invent skills, employers, or metrics on my resume?",
    a: "Never. Every tailored resume, cover letter, and application answer is strictly grounded in your verified candidate profile. If a bullet point could benefit from quantitative metrics, ApplyX AI asks you for the real number instead of fabricating one.",
  },
  {
    q: "Does One-Click Apply submit applications without my permission?",
    a: "No. One-Click Apply prepares your complete application pack (tailored resume, cover letter, answers, readiness check, and copy-ready details) and presents a dedicated review screen. You always review and approve before opening the official link or confirming submission.",
  },
  {
    q: "Is my compatibility match score an official employer ATS score?",
    a: "No. Our match score is a transparent, weighted calculation across skills, experience, education, projects, and keywords to help you spot gaps and tailor effectively.",
  },
  {
    q: "How is my resume and personal data protected?",
    a: "All user data is isolated with PostgreSQL Row-Level Security (RLS) and uploaded resumes are stored in private storage buckets accessed only through short-lived signed URLs. You can export or delete your account data at any time.",
  },
];

export default function FaqPage() {
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
        <PageEnter>
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            Help Center
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Frequently Asked Questions
          </h1>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            Clear answers about factual AI grounding, One-Click Apply review, and data privacy.
          </p>
        </PageEnter>

        <StaggerGroup className="mt-10 space-y-4">
          {FAQS.map((item, idx) => (
            <details
              key={item.q}
              open={idx === 0}
              data-motion-item
              className="group rounded-xl border border-border bg-card shadow-xs transition-colors hover:border-primary/30"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-6 text-base font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span>{item.q}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <p className="px-6 pb-6 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </StaggerGroup>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 p-6">
          <div>
            <h2 className="text-base font-semibold">Still have questions?</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Reach out to our team for support, feedback, or security inquiries.
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link href="/contact">Contact Us</Link>
          </Button>
        </div>
      </main>
      <Footer />
    </div>
  );
}
