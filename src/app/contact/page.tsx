import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Mail, Shield } from "lucide-react";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact the ApplyX AI team for support, security inquiries, or feedback.",
};

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <PageEnter>
          <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">
            Get in Touch
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Contact Us</h1>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            Have questions about ApplyX AI, enterprise deployments, or security? Reach out directly.
          </p>
        </PageEnter>

        <StaggerGroup className="mt-10 grid gap-6 sm:grid-cols-2">
          <Card
            data-motion-item
            className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
          >
            <CardHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <Mail className="h-5 w-5" />
              </div>
              <CardTitle>General Support</CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-relaxed text-muted-foreground">
              Email us at{" "}
              <a
                href="mailto:support@applyx.ai"
                className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
              >
                support@applyx.ai
              </a>{" "}
              for account assistance or product feedback.
            </CardContent>
          </Card>

          <Card
            data-motion-item
            className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"
          >
            <CardHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <Shield className="h-5 w-5" />
              </div>
              <CardTitle>Security &amp; Privacy</CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-relaxed text-muted-foreground">
              Report security concerns or privacy requests to{" "}
              <a
                href="mailto:security@applyx.ai"
                className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
              >
                security@applyx.ai
              </a>
              .
            </CardContent>
          </Card>
        </StaggerGroup>
      </main>
      <Footer />
    </div>
  );
}
