import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandMark } from "@/components/ui/brand-mark";
import { PageEnter } from "@/components/motion/page-enter";

interface AuthShellProps {
  children: React.ReactNode;
}

/**
 * Shared layout shell for authentication pages (/login, /register, /forgot-password, /reset-password).
 */
export function AuthShell({ children }: AuthShellProps) {
  return (
    <main className="relative flex min-h-screen flex-col justify-center overflow-x-clip bg-muted/30 px-4 py-10 sm:py-14">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 bg-[radial-gradient(ellipse_at_top,rgba(79,70,229,0.12),transparent_70%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.18),transparent_70%)]"
      />
      <div className="mx-auto mb-6 flex w-full max-w-md items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to home
        </Link>
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground"
        >
          <BrandMark size="sm" />
          <span>ApplyX AI</span>
        </Link>
      </div>
      <PageEnter className="mx-auto w-full max-w-md">{children}</PageEnter>
    </main>
  );
}
