import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";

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
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
        <h1 className="text-4xl font-bold tracking-tight">Frequently Asked Questions</h1>
        <div className="mt-8 space-y-6">
          {FAQS.map((item) => (
            <div key={item.q} className="rounded-xl border border-border bg-card p-6">
              <h2 className="text-base font-semibold">{item.q}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{item.a}</p>
            </div>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
