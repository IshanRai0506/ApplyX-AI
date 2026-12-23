"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileArchive,
  FileText,
  FolderOpen,
  Info,
  Layers,
  Lock,
  Puzzle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  Upload,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";

interface ExtensionPacksSummary {
  connected: boolean;
  userEmail: string;
  packs: Array<{
    applicationId: string;
    jobTitle: string;
    company: string;
    status: string;
  }>;
  resumes: Array<{
    id: string;
    title: string;
    fileName: string | null;
    isMaster: boolean;
  }>;
}

type ApiCheckState =
  | { kind: "loading" }
  | { kind: "connected"; data: ExtensionPacksSummary; checkedAt: string }
  | { kind: "unauthenticated"; checkedAt: string }
  | { kind: "error"; message: string; checkedAt: string };

interface InstallStep {
  title: string;
  body: string;
  tag?: {
    label: string;
    tone: "indigo" | "emerald" | "amber";
    icon: "zip" | "folder" | "reload";
  };
  copyValue?: string;
  copyLabel?: string;
}

const SUPPORTED_PORTALS = [
  {
    name: "Greenhouse",
    initials: "GH",
    domains: ["boards.greenhouse.io", "job-boards.greenhouse.io"],
    note: "Supports both classic and updated Greenhouse job boards.",
  },
  {
    name: "Lever",
    initials: "LV",
    domains: ["jobs.lever.co"],
    note: "Fills candidate details, links, cover letter, and custom fields.",
  },
  {
    name: "Ashby",
    initials: "AS",
    domains: ["jobs.ashbyhq.com"],
    note: "Maps standard application inputs and highlights required gaps.",
  },
  {
    name: "Workable",
    initials: "WK",
    domains: ["apply.workable.com"],
    note: "Assists with Workable hosted application forms for review.",
  },
];

const EXTENSION_DOWNLOAD_PATH = "/downloads/applyx-extension-v0.3.0.zip";
const EXTENSION_ARCHIVE_NAME = "applyx-extension-v0.3.0.zip";
const EXTENSION_ARCHIVE_META = "18.8 KB · Manifest V3 · 8 runtime files";

const FIRST_TIME_STEPS: InstallStep[] = [
  {
    title: "Download and extract the v0.3.0 archive",
    body: "Use the Download Extension v0.3.0 button above, then unzip applyx-extension-v0.3.0.zip into a permanent folder on your computer that you won't move or delete.",
    tag: { label: "Extract ZIP", tone: "amber", icon: "zip" },
  },
  {
    title: "Open Chrome Extensions & enable Developer mode",
    body: "Open a new tab, paste chrome://extensions into the address bar, and toggle Developer mode on in the top-right corner.",
    copyValue: "chrome://extensions",
    copyLabel: "Extensions URL",
  },
  {
    title: "Load the unpacked extension folder",
    body: "Click Load unpacked and choose the extracted folder that contains manifest.json directly inside it.",
    tag: { label: "Load unpacked", tone: "indigo", icon: "folder" },
  },
  {
    title: "Pin and open ApplyX AI v0.3.0",
    body: "Pin ApplyX AI — Assisted Application Copilot from Chrome's puzzle icon menu, then open it while signed in to ApplyX.",
  },
];

const UPDATE_STEPS: InstallStep[] = [
  {
    title: "Download and extract the v0.3.0 archive",
    body: "Download applyx-extension-v0.3.0.zip using the button above and unzip it to a clean folder, or copy its contents over your existing unpacked extension directory.",
    tag: { label: "Extract ZIP", tone: "amber", icon: "zip" },
  },
  {
    title: "Go to chrome://extensions",
    body: "Locate your existing ApplyX AI — Assisted Application Copilot card in the extensions list.",
    copyValue: "chrome://extensions",
    copyLabel: "Extensions URL",
  },
  {
    title: "Reload or replace the unpacked extension",
    body: "If you replaced files in place, click the circular Reload icon. If you used a new folder, remove the old unpacked card and click Load unpacked on the new folder.",
    tag: { label: "Reload extension", tone: "emerald", icon: "reload" },
  },
  {
    title: "Confirm version 0.3.0",
    body: "Verify the extension card displays version 0.3.0, then open the popup and click Refresh.",
  },
  {
    title: "Refresh any open ATS tabs",
    body: "Reload open Greenhouse, Lever, Ashby, or Workable tabs so Chrome injects the updated v0.3.0 Shadow DOM review banner.",
  },
];

const TROUBLESHOOTING_ITEMS = [
  {
    question: "Why does the extension popup show Disconnected?",
    answer:
      "The extension authenticates using your existing ApplyX browser session cookie on apply-x-ai.vercel.app. Sign in to ApplyX in the same Chrome profile, then click the Refresh button inside the extension popup.",
  },
  {
    question: "Why does Extension Installed say “Not auto-detected”?",
    answer:
      "Chrome protects user privacy by preventing normal web pages from silently scanning which extensions you have installed. Verify manually at chrome://extensions that ApplyX AI — Assisted Application Copilot v0.3.0 is enabled.",
  },
  {
    question: "Why do I still need to upload my resume file manually?",
    answer:
      "For browser security, Chrome extensions cannot silently attach local files into ATS file inputs. The v0.3.0 popup shows your selected reference resume and reminds you to pick the matching PDF before submitting.",
  },
  {
    question: "I updated to v0.3.0 — why do I still see the old popup or banner?",
    answer:
      "Make sure you clicked the Reload button on the ApplyX card in chrome://extensions, confirmed the version reads 0.3.0, and refreshed any open job application tab.",
  },
];

const STEP_TAG_STYLES = {
  amber:
    "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  indigo:
    "border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300",
  emerald:
    "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
} as const;

function StepTagIcon({ icon }: { icon: "zip" | "folder" | "reload" }) {
  if (icon === "zip") return <FileArchive className="h-3 w-3 shrink-0" />;
  if (icon === "folder") return <FolderOpen className="h-3 w-3 shrink-0" />;
  return <RefreshCw className="h-3 w-3 shrink-0" />;
}

function formatCheckTime(date: Date): string {
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function CopyChip({
  value,
  label,
  copiedKey,
  onCopy,
}: {
  value: string;
  label?: string;
  copiedKey: string | null;
  onCopy: (value: string, label?: string) => void;
}) {
  const isCopied = copiedKey === value;
  return (
    <button
      type="button"
      onClick={() => onCopy(value, label)}
      className="mt-2 inline-flex max-w-full items-center gap-2 rounded-lg border border-border/80 bg-muted/50 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-indigo-500/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      aria-label={`Copy ${value}`}
    >
      <code className="truncate font-mono text-xs text-foreground">{value}</code>
      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
        {isCopied ? (
          <>
            <Check className="h-3.5 w-3.5 text-emerald-500" />
            <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            <span>Copy</span>
          </>
        )}
      </span>
    </button>
  );
}

function StepTimeline({
  steps,
  accent,
  copiedKey,
  onCopy,
}: {
  steps: InstallStep[];
  accent: "indigo" | "emerald";
  copiedKey: string | null;
  onCopy: (value: string, label?: string) => void;
}) {
  const circleClass =
    accent === "indigo"
      ? "bg-indigo-500/15 text-indigo-700 ring-1 ring-indigo-500/25 dark:text-indigo-300"
      : "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/25 dark:text-emerald-300";

  return (
    <ol className="relative space-y-5">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li key={step.title} className="relative flex gap-4">
            {/* Vertical connector line */}
            {!isLast && (
              <span
                aria-hidden="true"
                className="absolute left-[13px] top-8 bottom-[-20px] w-px bg-border/80"
              />
            )}
            <span
              className={`relative z-10 mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${circleClass}`}
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 space-y-1.5 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold leading-snug text-foreground">
                  {step.title}
                </p>
                {step.tag && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STEP_TAG_STYLES[step.tag.tone]}`}
                  >
                    <StepTagIcon icon={step.tag.icon} />
                    {step.tag.label}
                  </span>
                )}
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {step.body}
              </p>
              {step.copyValue && (
                <CopyChip
                  value={step.copyValue}
                  label={step.copyLabel}
                  copiedKey={copiedKey}
                  onCopy={onCopy}
                />
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function ExtensionPage() {
  const { toast } = useToast();
  const [check, setCheck] = useState<ApiCheckState>({ kind: "loading" });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setCheck({ kind: "loading" });
    try {
      const response = await fetch("/api/extension/packs", {
        method: "GET",
        cache: "no-store",
      });
      const checkedAt = formatCheckTime(new Date());

      if (response.status === 401) {
        setCheck({ kind: "unauthenticated", checkedAt });
        return;
      }

      if (!response.ok) {
        setCheck({
          kind: "error",
          message: `Status check returned HTTP ${response.status}.`,
          checkedAt,
        });
        return;
      }

      const data = (await response.json()) as ExtensionPacksSummary;
      setCheck({ kind: "connected", data, checkedAt });
    } catch {
      const checkedAt = formatCheckTime(new Date());
      setCheck({
        kind: "error",
        message: "Could not reach /api/extension/packs. Check your connection and retry.",
        checkedAt,
      });
    }
  }, []);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  const handleCopy = useCallback(
    async (value: string, label?: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopiedKey(value);
        toast({
          title: `Copied ${label ? label.toLowerCase() : value}`,
          description: value,
          variant: "success",
        });
        setTimeout(() => {
          setCopiedKey((current) => (current === value ? null : current));
        }, 1800);
      } catch {
        toast({
          title: "Copy failed",
          description: `Please copy manually: ${value}`,
          variant: "error",
        });
      }
    },
    [toast]
  );

  const packsCount = check.kind === "connected" ? check.data.packs.length : 0;
  const resumesCount = check.kind === "connected" ? check.data.resumes.length : 0;

  return (
    <PageEnter className="min-w-0 space-y-8 pb-8">
      <PageHeader
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Chrome Extension" },
        ]}
        title="Chrome Extension"
        description="Manage your ApplyX AI Assisted Application Copilot (v0.3.0), review real API-verified account readiness, and follow safe installation or update steps."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={runCheck}
            disabled={check.kind === "loading"}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${check.kind === "loading" ? "animate-spin" : ""}`}
            />
            Refresh status
          </Button>
        }
      />

      {/* Hero banner matching Chrome Extension v0.3.0 aesthetic */}
      <Card className="relative overflow-hidden border-indigo-500/30 bg-gradient-to-br from-slate-950 via-indigo-950/75 to-slate-950 text-slate-100 shadow-sm">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl"
        />
        <CardContent className="relative flex flex-col gap-7 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-4">
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/30 bg-indigo-500/15 shadow-md">
                <BrandMark size="md" />
              </div>
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full border border-indigo-400/35 bg-indigo-500/20 px-2.5 py-0.5 font-mono text-xs font-medium text-indigo-100">
                    v0.3.0
                  </span>
                  <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-900/70 px-2.5 py-0.5 text-xs font-medium text-slate-200">
                    Manifest V3
                  </span>
                  <span className="inline-flex items-center rounded-full border border-emerald-400/25 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-200">
                    Never auto-submits
                  </span>
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                  ApplyX AI — Assisted Application Copilot
                </h2>
              </div>
            </div>

            <p className="max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-[15px]">
              User-controlled autofill for Greenhouse, Lever, Ashby, and Workable. Uses an
              isolated Shadow DOM review banner so page styles never overlap your controls, and
              always leaves the final submission in your hands.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button size="default" asChild>
                <Link href="/dashboard/one-click-apply">
                  Prepare Application Pack
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                variant="outline"
                size="default"
                asChild
                className="border-slate-600 bg-slate-900/70 text-slate-100 hover:bg-slate-800 hover:text-white"
              >
                <a href="#install-guide">
                  Install or Update v0.3.0
                  <ArrowDown className="h-4 w-4" />
                </a>
              </Button>
            </div>

            {check.kind !== "loading" && (
              <p className="text-xs text-slate-300">
                Account &amp; pack status last checked at{" "}
                <span className="font-medium text-white">{check.checkedAt}</span> via{" "}
                <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-indigo-200">
                  GET /api/extension/packs
                </code>
              </p>
            )}
          </div>

          {/* Intentional Pending Publication status panel (no fake Store URL) */}
          <div className="flex w-full shrink-0 flex-col gap-3 rounded-xl border border-dashed border-amber-400/40 bg-slate-900/80 p-5 lg:w-72">
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
                <Store className="h-4 w-4" />
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200">
                <Clock className="h-3.5 w-3.5" />
                Pending Publication
              </span>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-white">Chrome Web Store</p>
              <p className="text-xs leading-relaxed text-slate-200">
                ApplyX AI is not yet published on the Chrome Web Store. Please use the{" "}
                <strong className="font-medium text-white">unpacked v0.3.0 installation</strong>{" "}
                below while Store review is pending.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Three strictly separated verification states */}
      <section aria-labelledby="extension-status-heading" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2
              id="extension-status-heading"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              Verification Status
            </h2>
            <p className="text-sm text-muted-foreground">
              Three separate checks — account sign-in never proves the extension is installed.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {check.kind === "loading" ? (
              <span>Checking account &amp; pack status…</span>
            ) : (
              <span>
                Last checked:{" "}
                <span className="font-medium text-foreground">{check.checkedAt}</span>
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {/* State 1: Extension Installed */}
          <Card className="flex h-full flex-col border-border/80">
            <CardHeader className="space-y-3 pb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Check 01
                </span>
                <Badge variant="outline" className="px-2.5 py-0.5 text-xs">
                  Not auto-detected
                </Badge>
              </div>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
                  <Puzzle className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <CardTitle className="text-base">Extension Installed</CardTitle>
                  <CardDescription className="text-xs">
                    Browser-side installation
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
              <p>
                Regular web pages cannot silently detect installed Chrome extensions. ApplyX never
                shows a fake live connection badge.
              </p>
              <div className="rounded-lg border border-border/70 bg-muted/40 p-3 text-xs leading-relaxed">
                Open <code className="font-mono text-foreground">chrome://extensions</code> and
                confirm <span className="font-medium text-foreground">v0.3.0</span> is enabled.
              </div>
              <div className="mt-auto border-t border-border/60 pt-4">
                <p className="mb-2 text-xs font-medium text-foreground">Next recommended action</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => handleCopy("chrome://extensions", "Extensions URL")}
                >
                  {copiedKey === "chrome://extensions" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {copiedKey === "chrome://extensions"
                    ? "Copied chrome://extensions"
                    : "Copy chrome://extensions"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* State 2: ApplyX Account Connected */}
          <Card className="flex h-full flex-col border-border/80">
            <CardHeader className="space-y-3 pb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Check 02
                </span>
                {check.kind === "loading" && (
                  <Badge variant="secondary" className="px-2.5 py-0.5 text-xs">
                    Checking…
                  </Badge>
                )}
                {check.kind === "connected" && (
                  <Badge variant="success" className="px-2.5 py-0.5 text-xs">
                    Connected
                  </Badge>
                )}
                {check.kind === "unauthenticated" && (
                  <Badge variant="warning" className="px-2.5 py-0.5 text-xs">
                    Sign in required
                  </Badge>
                )}
                {check.kind === "error" && (
                  <Badge variant="destructive" className="px-2.5 py-0.5 text-xs">
                    Check failed
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <CardTitle className="text-base">ApplyX Account</CardTitle>
                  <CardDescription className="text-xs">
                    Live API check (/api/extension/packs)
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
              {check.kind === "loading" && (
                <div className="space-y-2.5">
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-12 w-full" />
                </div>
              )}

              {check.kind === "connected" && (
                <>
                  <p>
                    Your ApplyX session is authenticated and can serve application packs to the
                    extension when opened in this Chrome profile.
                  </p>
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-200">
                    Signed in as{" "}
                    <span className="break-all font-semibold">{check.data.userEmail}</span>
                  </div>
                  <div className="mt-auto border-t border-border/60 pt-4">
                    <p className="mb-2 text-xs font-medium text-foreground">
                      Next recommended action
                    </p>
                    <Button variant="outline" size="sm" className="w-full" onClick={runCheck}>
                      <RefreshCw className="h-4 w-4" />
                      Re-check account status
                    </Button>
                  </div>
                </>
              )}

              {check.kind === "unauthenticated" && (
                <>
                  <p>
                    Your browser session has expired or you are signed out. Sign in again so the
                    extension can load your prepared packs.
                  </p>
                  <div className="mt-auto border-t border-border/60 pt-4">
                    <p className="mb-2 text-xs font-medium text-foreground">
                      Next recommended action
                    </p>
                    <Button size="sm" className="w-full" asChild>
                      <Link href="/login">
                        Sign in to ApplyX
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                </>
              )}

              {check.kind === "error" && (
                <>
                  <div className="flex items-start gap-2 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs leading-relaxed text-red-700 dark:text-red-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{check.message}</span>
                  </div>
                  <div className="mt-auto border-t border-border/60 pt-4">
                    <p className="mb-2 text-xs font-medium text-foreground">
                      Next recommended action
                    </p>
                    <Button size="sm" variant="outline" className="w-full" onClick={runCheck}>
                      <RefreshCw className="h-4 w-4" />
                      Retry status check
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* State 3: Ready to Autofill */}
          <Card className="flex h-full flex-col border-border/80">
            <CardHeader className="space-y-3 pb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Check 03
                </span>
                {check.kind === "loading" && (
                  <Badge variant="secondary" className="px-2.5 py-0.5 text-xs">
                    Checking…
                  </Badge>
                )}
                {check.kind === "connected" && packsCount > 0 && (
                  <Badge variant="success" className="px-2.5 py-0.5 text-xs">
                    Packs ready
                  </Badge>
                )}
                {check.kind === "connected" && packsCount === 0 && (
                  <Badge variant="warning" className="px-2.5 py-0.5 text-xs">
                    No packs yet
                  </Badge>
                )}
                {(check.kind === "unauthenticated" || check.kind === "error") && (
                  <Badge variant="outline" className="px-2.5 py-0.5 text-xs">
                    Unavailable
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
                  <Sparkles className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <CardTitle className="text-base">Ready to Autofill</CardTitle>
                  <CardDescription className="text-xs">
                    Prepared packs &amp; reference resumes
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
              {check.kind === "loading" && (
                <div className="space-y-2.5">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-4 w-3/4" />
                </div>
              )}

              {check.kind === "connected" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
                      <div className="text-xl font-semibold leading-none text-foreground">
                        {packsCount}
                      </div>
                      <div className="mt-1.5 text-xs text-muted-foreground">
                        Application {packsCount === 1 ? "pack" : "packs"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
                      <div className="text-xl font-semibold leading-none text-foreground">
                        {resumesCount}
                      </div>
                      <div className="mt-1.5 text-xs text-muted-foreground">
                        Reference {resumesCount === 1 ? "resume" : "resumes"}
                      </div>
                    </div>
                  </div>
                  <p>
                    {packsCount > 0
                      ? "Your account data is ready. After verifying v0.3.0 in Chrome, open any supported ATS form to fill."
                      : "Prepare at least one application pack so the extension has tailored details to autofill."}
                  </p>
                  <div className="mt-auto border-t border-border/60 pt-4">
                    <p className="mb-2 text-xs font-medium text-foreground">
                      Next recommended action
                    </p>
                    <Button
                      size="sm"
                      variant={packsCount > 0 ? "outline" : "default"}
                      className="w-full"
                      asChild
                    >
                      <Link href="/dashboard/one-click-apply">
                        {packsCount > 0 ? "Manage Application Packs" : "Prepare Application Pack"}
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                </>
              )}

              {(check.kind === "unauthenticated" || check.kind === "error") && (
                <>
                  <p>
                    Complete the ApplyX account check first so we can verify your prepared
                    application packs and reference resumes.
                  </p>
                  <div className="mt-auto border-t border-border/60 pt-4">
                    <p className="mb-2 text-xs font-medium text-foreground">
                      Next recommended action
                    </p>
                    <Button size="sm" variant="outline" className="w-full" disabled>
                      Waiting on Check 02
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Install & Update visual step-by-step guides */}
      <section id="install-guide" className="scroll-mt-20 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Installation &amp; Update Guide (v0.3.0)
          </h2>
          <p className="text-sm text-muted-foreground">
            Download the verified v0.3.0 archive, then choose the guide below that matches your
            current setup. Always confirm version{" "}
            <span className="font-mono text-foreground">0.3.0</span> after reloading.
          </p>
        </div>

        {/* Prominent static ZIP download banner */}
        <Card className="border-indigo-500/30 bg-indigo-500/[0.04] dark:bg-indigo-500/[0.07]">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                <FileArchive className="h-5 w-5" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  ApplyX AI Chrome Extension Package (v0.3.0)
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <code className="break-all font-mono text-foreground/90">
                    {EXTENSION_ARCHIVE_NAME}
                  </code>{" "}
                  · {EXTENSION_ARCHIVE_META}
                </p>
              </div>
            </div>
            <Button size="default" className="w-full shrink-0 sm:w-auto" asChild>
              <a href={EXTENSION_DOWNLOAD_PATH} download={EXTENSION_ARCHIVE_NAME}>
                <Download className="h-4 w-4" />
                Download Extension v0.3.0
              </a>
            </Button>
          </CardContent>
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="border-border/80">
            <CardHeader className="pb-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <Upload className="h-5 w-5" />
                </span>
                <div>
                  <CardTitle className="text-base">First-Time Install (Unpacked)</CardTitle>
                  <CardDescription className="text-sm">
                    Use while Chrome Web Store publication is pending review.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <StepTimeline
                steps={FIRST_TIME_STEPS}
                accent="indigo"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
            </CardContent>
          </Card>

          <Card className="border-indigo-500/25">
            <CardHeader className="pb-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <RefreshCw className="h-5 w-5" />
                </span>
                <div>
                  <CardTitle className="text-base">
                    Update Existing Extension to v0.3.0
                  </CardTitle>
                  <CardDescription className="text-sm">
                    Already loaded an older unpacked build? Upgrade cleanly here.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <StepTimeline
                steps={UPDATE_STEPS}
                accent="emerald"
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Supported ATS Platforms */}
      <Card className="border-border/80">
        <CardHeader className="pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <Layers className="h-5 w-5" />
              </span>
              <div>
                <CardTitle className="text-base">Supported ATS Portals</CardTitle>
                <CardDescription className="text-sm">
                  Host permissions are scoped strictly to these four job application platforms.
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="px-2.5 py-1 text-xs">
              Human-in-the-loop · Never auto-submits
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SUPPORTED_PORTALS.map((portal) => (
              <div
                key={portal.name}
                className="flex min-w-0 flex-col justify-between rounded-xl border border-border/75 bg-muted/25 p-4 transition-colors hover:border-indigo-500/30"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/20 bg-indigo-500/10 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                      <Building2 className="sr-only" />
                      {portal.initials}
                    </span>
                    <h3 className="text-sm font-semibold text-foreground">{portal.name}</h3>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {portal.note}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border/50 pt-3">
                  {portal.domains.map((domain) => (
                    <code
                      key={domain}
                      className="break-all rounded-md border border-border/70 bg-background px-2 py-0.5 font-mono text-[11px] text-foreground/85"
                    >
                      {domain}
                    </code>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Security & Troubleshooting */}
      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="border-border/80 lg:col-span-2">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Lock className="h-5 w-5" />
              </span>
              <div>
                <CardTitle className="text-base">Security &amp; Privacy</CardTitle>
                <CardDescription className="text-sm">
                  Least-privilege architecture in v0.3.0.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3.5 text-sm leading-relaxed text-muted-foreground">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                Only requests the minimal{" "}
                <code className="font-mono text-xs text-foreground">activeTab</code> permission — no
                broad browsing-history or unused storage permissions.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>No passwords, API keys, or auth tokens are stored in extension storage.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                Injected review banner runs inside an isolated Shadow DOM to avoid overlapping ATS
                styles.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                Always leaves the final submit button for you to review and click manually.
              </span>
            </div>
            <div className="mt-2 flex items-start gap-2.5 rounded-lg border border-border/75 bg-muted/40 p-3.5 text-xs leading-relaxed text-foreground/85">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>
                Resume PDFs must still be attached manually on ATS forms because Chrome blocks
                silent local file uploads.
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 lg:col-span-3">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <Info className="h-5 w-5" />
              </span>
              <div>
                <CardTitle className="text-base">Troubleshooting</CardTitle>
                <CardDescription className="text-sm">
                  Common questions when installing or updating v0.3.0.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {TROUBLESHOOTING_ITEMS.map((item) => (
              <details
                key={item.question}
                className="group rounded-xl border border-border/75 bg-muted/20 transition-colors open:border-indigo-500/30 open:bg-muted/35"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-medium leading-snug text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl">
                  <span>{item.question}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180" />
                </summary>
                <div className="border-t border-border/50 px-4 pb-4 pt-3 text-sm leading-relaxed text-muted-foreground">
                  {item.answer}
                </div>
              </details>
            ))}
          </CardContent>
        </Card>
      </div>
    </PageEnter>
  );
}
