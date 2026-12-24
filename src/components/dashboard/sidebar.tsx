"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BarChart3,
  Bookmark,
  Briefcase,
  FileSearch,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Puzzle,
  Settings,
  Sun,
  Target,
  UserCheck,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/ui/brand-mark";
import { useTheme } from "@/components/theme-provider";
import { useToast } from "@/components/ui/toast";
import { performSignOut } from "@/lib/logout";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { NotificationCenter } from "@/components/dashboard/notification-center";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchQuery?: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/dashboard/jobs", label: "Discover Jobs", icon: Briefcase },
      {
        href: "/dashboard/jobs?saved=true",
        label: "Saved Jobs",
        icon: Bookmark,
        matchQuery: "saved=true",
      },
      { href: "/dashboard/one-click-apply", label: "One-Click Apply", icon: Zap },
      { href: "/dashboard/extension", label: "Chrome Extension", icon: Puzzle },
    ],
  },
  {
    label: "Documents",
    items: [
      { href: "/dashboard/resumes", label: "Resume Library", icon: FolderOpen },
      { href: "/dashboard/resume-builder", label: "Resume Builder", icon: PenTool },
      { href: "/dashboard/cover-letters", label: "Cover Letters", icon: FileText },
    ],
  },
  {
    label: "Insights & Prep",
    items: [
      { href: "/dashboard/tracker", label: "Applications", icon: BarChart3 },
      { href: "/dashboard/matches", label: "Career Insights", icon: Target },
      { href: "/dashboard/analyzer", label: "Job Analyzer", icon: FileSearch },
      { href: "/dashboard/assistant", label: "App Assistant", icon: Wand2 },
      { href: "/dashboard/interviews", label: "Interview Prep", icon: MessageSquareText },
    ],
  },
  {
    label: "Account",
    items: [
      { href: "/dashboard/profile", label: "Profile", icon: UserCheck },
      { href: "/dashboard/settings", label: "Settings", icon: Settings },
    ],
  },
];

function getInitials(email: string): string {
  const local = email.split("@")[0] || "U";
  const parts = local.split(/[._-]+/).filter(Boolean);
  const first = parts[0]?.[0];
  const second = parts[1]?.[0];
  if (first && second) {
    return `${first}${second}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function getDisplayName(email: string): string {
  const local = email.split("@")[0] || "Account";
  const cleaned = local
    .replace(/\d+$/g, "")
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
  return cleaned || local;
}

export function DashboardShell({
  userEmail,
  children,
}: {
  userEmail: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [navScrolling, setNavScrolling] = useState(false);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signingOutRef = useRef(false);
  const mobileToggleRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const handleNavScroll = () => {
    setNavScrolling(true);
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      setNavScrolling(false);
    }, 700);
  };

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const getFocusables = () =>
      Array.from(
        mobileDrawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((el) => el.offsetParent !== null);

    getFocusables()[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        mobileToggleRef.current?.focus();
        return;
      }

      if (event.key === "Tab") {
        const focusables = getFocusables();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("applyx-sidebar-collapsed");
      if (saved === "true") setCollapsed(true);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("applyx-sidebar-collapsed", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: string, session: unknown) => {
      // Skip listener navigation when explicit handleLogout owns the transition
      if (signingOutRef.current) return;
      if (event === "SIGNED_OUT" || (!session && event !== "INITIAL_SESSION")) {
        window.location.assign("/login");
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleLogout = async () => {
    if (signingOutRef.current) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      window.location.assign("/login");
      return;
    }

    signingOutRef.current = true;
    setSigningOut(true);

    const res = await performSignOut(
      () => supabase.auth.signOut(),
      (url) => window.location.assign(url)
    );

    if (!res.ok) {
      signingOutRef.current = false;
      setSigningOut(false);
      toast({
        title: "Sign out failed",
        description: res.error ?? "Please try again.",
        variant: "error",
      });
    }
  };

  const isSavedView = pathname === "/dashboard/jobs" && searchParams.get("saved") === "true";

  const isItemActive = (item: NavItem) => {
    if (item.matchQuery === "saved=true") {
      return isSavedView;
    }
    if (item.href === "/dashboard/jobs") {
      return pathname.startsWith("/dashboard/jobs") && !isSavedView;
    }
    if (item.href === "/dashboard") {
      return pathname === "/dashboard";
    }
    return pathname.startsWith(item.href);
  };

  const activeItem =
    NAV_GROUPS.flatMap((g) => g.items).find((item) => isItemActive(item)) ?? NAV_GROUPS[0]?.items[0];

  const displayName = getDisplayName(userEmail);
  const initials = getInitials(userEmail);

  const renderSidebar = (isCompact: boolean, isMobile = false) => (
    <div className="flex h-full flex-col bg-card">
      {/* Brand Header — anchored top, aligned with the 56px (h-14) utility bar */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-border/70",
          isCompact ? "justify-center px-2" : "justify-between px-4"
        )}
      >
        <Link
          href="/dashboard"
          onClick={() => setMobileOpen(false)}
          className="group flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={isCompact ? "ApplyX AI — Career Copilot" : undefined}
        >
          <BrandMark size="md" className="transition-transform duration-150 group-hover:scale-[1.03]" />
          {!isCompact && (
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[14px] font-semibold leading-tight tracking-[-0.01em] text-foreground">
                ApplyX AI
              </span>
              <span className="truncate text-[11px] font-medium leading-tight text-muted-foreground/85">
                Career Copilot
              </span>
            </div>
          )}
        </Link>

        {isMobile ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setMobileOpen(false);
              mobileToggleRef.current?.focus();
            }}
            aria-label="Close navigation menu"
            className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </Button>
        ) : (
          !isCompact && (
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              aria-expanded={!collapsed}
              title="Collapse sidebar"
              className="hidden h-7 w-7 shrink-0 rounded-md text-muted-foreground/80 transition-colors hover:bg-muted/70 hover:text-foreground lg:inline-flex"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )
        )}
      </div>

      {/* Expand trigger when collapsed on desktop */}
      {isCompact && !isMobile && (
        <div className="hidden shrink-0 justify-center pt-3 lg:flex">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleCollapsed}
            aria-label="Expand sidebar"
            aria-expanded={!collapsed}
            title="Expand sidebar"
            className="h-8 w-8 rounded-lg text-muted-foreground/80 transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Independently Scrollable Navigation Region */}
      <nav
        aria-label="Dashboard navigation"
        onScroll={isCompact ? undefined : handleNavScroll}
        data-scrolling={!isCompact && navScrolling ? "true" : undefined}
        className={cn(
          "flex-1",
          isCompact
            ? "space-y-4 overflow-visible px-2.5 py-4"
            : "applyx-sidebar-scroll min-h-0 space-y-6 overflow-y-auto px-3 py-5"
        )}
      >
        {NAV_GROUPS.map((group, groupIndex) => (
          <div key={group.label} className="space-y-1">
            {isCompact ? (
              groupIndex > 0 && <div className="mx-auto my-2 h-px w-6 bg-border/80" aria-hidden="true" />
            ) : (
              <div className="mb-2 px-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/70">
                {group.label}
              </div>
            )}

            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isItemActive(item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={isCompact ? item.label : undefined}
                    aria-label={isCompact ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center rounded-lg text-[13.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isCompact
                        ? "mx-auto h-10 w-10 justify-center"
                        : cn(isMobile ? "h-10" : "h-9", "gap-3 px-2.5"),
                      active
                        ? "bg-indigo-500/[0.12] font-semibold text-indigo-900 dark:bg-indigo-500/[0.20] dark:text-white"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    {/* Refined vertical accent bar for active route */}
                    {active && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute left-0 top-1/2 -translate-y-1/2 rounded-full bg-indigo-600 dark:bg-indigo-400",
                          isCompact ? "h-5 w-[3px]" : "h-5 w-[3px]"
                        )}
                      />
                    )}
                    <Icon
                      className={cn(
                        "h-[17px] w-[17px] shrink-0 stroke-[1.75] transition-colors duration-150",
                        active
                          ? "text-indigo-700 dark:text-indigo-300"
                          : "text-muted-foreground/80 group-hover:text-foreground"
                      )}
                    />
                    {!isCompact && (
                      <span className="truncate leading-none">{item.label}</span>
                    )}

                    {/* Pure-CSS tooltip in collapsed icon-rail mode */}
                    {isCompact && (
                      <span
                        role="tooltip"
                        className="pointer-events-none invisible absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground opacity-0 shadow-md transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100"
                      >
                        {item.label}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Anchored Bottom Account Section */}
      <div className="shrink-0 border-t border-border/70 p-3">
        <div
          className={cn(
            "flex items-center rounded-xl border border-border/60 bg-muted/30 transition-colors",
            isCompact ? "justify-center border-transparent bg-transparent p-1" : "gap-3 p-2.5"
          )}
          title={isCompact ? `${displayName} (${userEmail})` : undefined}
        >
          <div className="relative shrink-0">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500/15 text-xs font-semibold tracking-tight text-indigo-700 ring-1 ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-200 dark:ring-indigo-400/25"
            >
              {initials}
            </span>
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-card"
            />
          </div>

          {!isCompact && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium leading-tight text-foreground">
                {displayName}
              </div>
              <div
                className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground"
                title={userEmail}
              >
                {userEmail}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                <span>Signed in</span>
              </div>
            </div>
          )}
        </div>

        <div className={cn("mt-2 flex items-center gap-1.5", isCompact && "flex-col")}>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className={cn(
              "inline-flex items-center rounded-lg text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isCompact ? "h-9 w-9 justify-center" : "h-8 flex-1 gap-2 px-2.5"
            )}
          >
            {theme === "dark" ? (
              <Sun className="h-[15px] w-[15px] shrink-0 stroke-[1.75]" />
            ) : (
              <Moon className="h-[15px] w-[15px] shrink-0 stroke-[1.75]" />
            )}
            {!isCompact && <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
            className={cn(
              "inline-flex items-center rounded-lg text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-red-500/10 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:hover:text-red-400",
              isCompact ? "h-9 w-9 justify-center" : "h-8 gap-1.5 px-2.5"
            )}
          >
            <LogOut className="h-[15px] w-[15px] shrink-0 stroke-[1.75]" />
            {!isCompact && <span>{signingOut ? "..." : "Sign out"}</span>}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Sidebar"
        className={cn(
          "hidden shrink-0 border-r border-border/70 bg-card transition-[width] duration-200 ease-out lg:block",
          collapsed ? "w-[72px]" : "w-[268px]"
        )}
      >
        <div className="sticky top-0 flex h-screen flex-col">
          {renderSidebar(collapsed, false)}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        {/* Desktop & Mobile Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/70 bg-card/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              ref={mobileToggleRef}
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label="Toggle sidebar menu"
              aria-expanded={mobileOpen}
              aria-controls="mobile-dashboard-sidebar"
              className="lg:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
            <Link href="/dashboard" className="flex items-center gap-2 font-semibold lg:hidden">
              <BrandMark size="sm" />
              <span className="text-sm">ApplyX AI</span>
            </Link>
            <div className="hidden items-center gap-2 text-sm lg:flex">
              <span className="text-muted-foreground">ApplyX AI</span>
              <span className="text-muted-foreground/40">/</span>
              <span className="font-medium text-foreground">{activeItem?.label ?? "Overview"}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <NotificationCenter />
            <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
              <Link href="/dashboard/jobs">
                <Briefcase className="h-3.5 w-3.5" />
                Discover Jobs
              </Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/dashboard/one-click-apply">
                <Zap className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">One-Click Apply</span>
                <span className="sm:hidden">Apply</span>
              </Link>
            </Button>
          </div>
        </header>

        {/* Mobile Slide-Out Navigation Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="applyx-overlay-open fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
              onClick={() => {
                setMobileOpen(false);
                mobileToggleRef.current?.focus();
              }}
              aria-hidden="true"
            />
            <aside
              id="mobile-dashboard-sidebar"
              ref={mobileDrawerRef}
              role="dialog"
              aria-modal="true"
              aria-label="Dashboard navigation menu"
              className="applyx-sidebar-in relative z-50 flex h-full w-[272px] max-w-[85vw] flex-col border-r border-border/70 bg-card shadow-2xl"
            >
              {renderSidebar(false, true)}
            </aside>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
