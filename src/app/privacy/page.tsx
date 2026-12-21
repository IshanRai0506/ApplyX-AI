import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Badge } from "@/components/ui/badge";
import { PageEnter } from "@/components/motion/page-enter";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "ApplyX AI Privacy Policy: how we store, protect, export, and delete your data.",
};

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <PageEnter>
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            Legal
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Privacy Policy</h1>
          <p className="mt-2 text-xs text-muted-foreground">Last updated: December 2026</p>
          <div className="mt-8 space-y-4 rounded-xl border border-border bg-card p-6 text-sm leading-relaxed text-muted-foreground shadow-xs sm:p-8">
            <p>
              ApplyX AI processes your candidate profile, uploaded resumes, job descriptions, and
              application records solely to provide job search, matching, and application preparation
              services to you.
            </p>
            <p>
              All database tables containing personal data are protected by PostgreSQL Row-Level
              Security (RLS). Uploaded resumes are stored in private storage buckets and accessed via
              short-lived signed URLs.
            </p>
            <p>
              You may export all of your stored data in JSON format or permanently delete your account
              and all associated files at any time from Dashboard Settings.
            </p>
          </div>
        </PageEnter>
      </main>
      <Footer />
    </div>
  );
}
