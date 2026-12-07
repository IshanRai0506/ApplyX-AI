import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Mail, Shield } from "lucide-react";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact the ApplyX AI team for support, security inquiries, or feedback.",
};

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-4xl font-bold tracking-tight">Contact Us</h1>
        <p className="mt-3 text-muted-foreground">
          Have questions about ApplyX AI, enterprise deployments, or security? Reach out directly.
        </p>

        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <Mail className="mb-2 h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <CardTitle>General Support</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Email us at{" "}
              <a href="mailto:support@applyx.ai" className="text-primary underline">
                support@applyx.ai
              </a>{" "}
              for account assistance or product feedback.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <Shield className="mb-2 h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <CardTitle>Security &amp; Privacy</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Report security concerns or privacy requests to{" "}
              <a href="mailto:security@applyx.ai" className="text-primary underline">
                security@applyx.ai
              </a>
              .
            </CardContent>
          </Card>
        </div>
      </main>
      <Footer />
    </div>
  );
}
