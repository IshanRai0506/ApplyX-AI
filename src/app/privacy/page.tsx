import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Badge } from "@/components/ui/badge";
import { PageEnter } from "@/components/motion/page-enter";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "ApplyX AI Privacy Policy covering account data, resumes, Chrome Extension v0.3.0 data practices, third-party services, and user controls.",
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

          <div className="mt-8 space-y-8 rounded-xl border border-border bg-card p-6 text-sm leading-relaxed text-muted-foreground shadow-xs sm:p-8">
            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-foreground">
                1. Information ApplyX AI Collects and Processes
              </h2>
              <p>
                When you create an account and use ApplyX AI, we process your account email,
                candidate profile details (such as name, phone number, location, work history,
                education, skills, and portfolio links), uploaded resumes, saved jobs, prepared
                application packs, cover letters, and application status records solely to provide
                job discovery, matching, and application preparation features to you.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-foreground">
                2. ApplyX AI Chrome Extension (v0.3.0) Data Practices
              </h2>
              <p>
                The ApplyX AI Chrome Extension is designed to assist you with filling job
                application forms on supported Applicant Tracking Systems (Greenhouse, Lever,
                Ashby, and Workable). It operates strictly under user control and never submits
                applications automatically.
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong className="font-medium text-foreground">
                    Data read from application pages:
                  </strong>{" "}
                  When you open the extension on a supported ATS page, the content script inspects
                  page metadata (hostname, URL, job title) and form field attributes (
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    name
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    id
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    label
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    placeholder
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    type
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    required
                  </code>
                  , and whether a non-sensitive input already contains a value) solely to map your
                  prepared pack fields and leave already-populated values unchanged.
                </li>
                <li>
                  <strong className="font-medium text-foreground">Fields never accessed:</strong>{" "}
                  The extension explicitly skips password fields, hidden inputs, CAPTCHA /
                  Turnstile / reCAPTCHA fields, and local file-upload contents. Resume PDFs must
                  always be selected manually by you.
                </li>
                <li>
                  <strong className="font-medium text-foreground">
                    Data transmitted to ApplyX AI:
                  </strong>{" "}
                  Using your existing HTTPS browser session cookie on{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    https://apply-x-ai.vercel.app
                  </code>
                  , the extension sends{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    GET /api/extension/packs
                  </code>{" "}
                  to retrieve your own prepared application packs and reference resume metadata, and{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
                    POST /api/extension/packs
                  </code>{" "}
                  to record only the autofill summary (application ID, filled count, missing
                  required count, and ATS portal name) in your application tracker.
                </li>
                <li>
                  <strong className="font-medium text-foreground">
                    No stored credentials or remote code:
                  </strong>{" "}
                  The extension does not store passwords, API keys, or permanent authentication
                  tokens in browser storage. All extension scripts are bundled locally with no
                  remote executable code.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-foreground">
                3. Third-Party Services &amp; Infrastructure
              </h2>
              <p>
                ApplyX AI uses trusted service providers strictly to operate the product for you:
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="font-medium text-foreground">Supabase:</strong> User
                  authentication, PostgreSQL database storage (protected by Row-Level Security),
                  and private file storage for uploaded resumes.
                </li>
                <li>
                  <strong className="font-medium text-foreground">Google Gemini API:</strong> Used
                  only when you trigger AI-assisted features (such as resume analysis, cover letter
                  drafting, or interview preparation) inside ApplyX AI.
                </li>
                <li>
                  <strong className="font-medium text-foreground">Vercel:</strong> Application
                  hosting and HTTPS delivery of the ApplyX AI web app and APIs.
                </li>
              </ul>
              <p>
                ApplyX AI does <strong className="font-medium text-foreground">not</strong> sell
                your personal data, serve third-party ads, or transfer Chrome Extension user data
                to data brokers or unrelated third parties.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-foreground">
                4. Security &amp; Data Protection
              </h2>
              <p>
                All database tables containing personal data are protected by PostgreSQL Row-Level
                Security (RLS). Uploaded resumes are stored in private storage buckets and accessed
                only by their verified owner via authenticated server-side requests or short-lived
                signed URLs.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-foreground">
                5. Your Data Controls (Export &amp; Deletion)
              </h2>
              <p>
                You may export all of your stored data in JSON format or permanently delete your
                account and all associated files at any time from{" "}
                <Link href="/dashboard/settings" className="text-primary hover:underline">
                  Dashboard Settings
                </Link>
                .
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-foreground">6. Contact</h2>
              <p>
                If you have questions about this Privacy Policy or how ApplyX AI handles your data,
                please reach out through our{" "}
                <Link href="/contact" className="text-primary hover:underline">
                  Contact &amp; Support page
                </Link>
                .
              </p>
            </section>
          </div>
        </PageEnter>
      </main>
      <Footer />
    </div>
  );
}
