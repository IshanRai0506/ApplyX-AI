import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Badge } from "@/components/ui/badge";
import { PageEnter } from "@/components/motion/page-enter";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "ApplyX AI Terms of Service and responsible job application guidelines.",
};

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <PageEnter>
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            Legal
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Terms of Service</h1>
          <p className="mt-2 text-xs text-muted-foreground">Last updated: December 2026</p>
          <div className="mt-8 space-y-4 rounded-xl border border-border bg-card p-6 text-sm leading-relaxed text-muted-foreground shadow-xs sm:p-8">
            <p>
              By using ApplyX AI, you agree to provide accurate candidate information and to review all
              AI-assisted materials before submitting applications to employers.
            </p>
            <p>
              ApplyX AI does not permit automated mass-application spam, CAPTCHA bypassing,
              authentication bypassing, or unauthorized scraping of third-party platforms.
            </p>
            <p>
              You retain full ownership of your resumes, cover letters, and application records.
            </p>
          </div>
        </PageEnter>
      </main>
      <Footer />
    </div>
  );
}
