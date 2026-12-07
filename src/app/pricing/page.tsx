import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check } from "lucide-react";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Simple, transparent pricing plans for students, graduates, and active job seekers.",
};

const TIERS = [
  {
    name: "Starter",
    price: "$0",
    period: "forever",
    description: "Essential tools to organize your profile, track applications, and match jobs.",
    features: [
      "Master candidate profile & resume storage",
      "Transparent job compatibility matching",
      "Unlimited manual job tracking & reminders",
      "PDF & DOCX resume exports",
    ],
    cta: "Get Started Free",
    highlighted: false,
  },
  {
    name: "Pro",
    price: "$19",
    period: "per month",
    description: "Full AI-assisted tailoring, One-Click Apply packs, and interview coaching.",
    features: [
      "Everything in Starter",
      "One-Click Apply preparation engine",
      "AI Job Description Analyzer",
      "Unlimited tailored resumes & cover letters",
      "AI Interview Prep & answer feedback",
    ],
    cta: "Start Pro Trial",
    highlighted: true,
  },
  {
    name: "Career Plus",
    price: "$39",
    period: "per month",
    description: "Priority AI throughput for intensive job searches and career transitions.",
    features: [
      "Everything in Pro",
      "Higher AI rate limits & usage priority",
      "Multi-role resume version history",
      "Full JSON data portability & export",
    ],
    cta: "Choose Career Plus",
    highlighted: false,
  },
];

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-4xl font-bold tracking-tight">Transparent Pricing</h1>
          <p className="mt-3 text-muted-foreground">
            Start free and upgrade only when you need high-volume AI tailoring and interview
            coaching.
          </p>
        </div>

        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {TIERS.map((tier) => (
            <Card
              key={tier.name}
              className={
                tier.highlighted ? "border-indigo-600 shadow-md dark:border-indigo-500" : ""
              }
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-xl">{tier.name}</CardTitle>
                  {tier.highlighted && <Badge>Recommended</Badge>}
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-4xl font-bold">{tier.price}</span>
                  <span className="text-sm text-muted-foreground">/ {tier.period}</span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{tier.description}</p>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 text-sm">
                  {tier.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter>
                <Button
                  variant={tier.highlighted ? "default" : "outline"}
                  className="w-full"
                  asChild
                >
                  <Link href="/register">{tier.cta}</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
