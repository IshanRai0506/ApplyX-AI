"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BarChart3,
  Bookmark,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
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
      { href: "/dashboard/jobs?saved=true", label: "Saved Jobs", icon: Bookmark, matchQuery: "saved=true" },
      { href: "/dashboard/one-click-apply", label: "One-Click Apply", icon: Zap },
      { href: "/dashboard/extension", label: "Browser Extension", icon: Puzzle },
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
  const signingOutRef = useRef(false);
  const mobileToggleRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);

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

  const renderNavContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col justify-between p-3">
      <div className="space-y-5">
        <div className={cn("flex items-center", isCompact ? "justify-center" : "justify-between px-2")}>
          <Link href="/dashboard" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <BrandMark />
            {!isCompact && (
              <div className="flex flex-col">
                <span className="text-sm font-semibold leading-none text-foreground">ApplyX AI</span>
                <span className="mt-0.5 text-[10px] font-medium text-muted-foreground">Career Copilot</span>
              </div>
            )}
          </Link>
          {!isCompact && (
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              aria-expanded={!collapsed}
              className="hidden h-7 w-7 text-muted-foreground lg:inline-flex"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
        </div>

        {isCompact && (
          <div className="hidden justify-center lg:flex">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapsed}
              aria-label="Expand sidebar"
              aria-expanded={!collapsed}
              className="h-7 w-7 text-muted-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}

        <nav aria-label="Dashboard navigation" className="space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!isCompact && (
                <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isItemActive(item);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      title={isCompact ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                        isCompact && "justify-center px-2",
                        active
                          ? "bg-primary/10 text-primary dark:bg-primary/20 dark:text-indigo-300"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="mt-6 space-y-2 border-t border-border pt-3">
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-lg px-2 py-1.5",
            isCompact && "justify-center px-0"
          )}
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
            aria-hidden="true"
          >
            {getInitials(userEmail)}
          </span>
          {!isCompact && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-foreground" title={userEmail}>
                {userEmail}
              </div>
              <div className="text-[11px] text-muted-foreground">Signed in</div>
            </div>
          )}
        </div>
        <div className={cn("flex items-center gap-1.5", isCompact && "flex-col")}>
          <Button
            variant="ghost"
            size={isCompact ? "icon" : "sm"}
            onClick={toggleTheme}
            aria-label="Toggle theme"
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className={cn(!isCompact && "flex-1 justify-start text-muted-foreground")}
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {!isCompact && <span>{theme === "dark" ? "Light" : "Dark"}</span>}
          </Button>
          <Button
            variant="ghost"
            size={isCompact ? "icon" : "sm"}
            onClick={handleLogout}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
            className="text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-border bg-card transition-[width] duration-200 lg:block",
          collapsed ? "w-[68px]" : "w-64"
        )}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">{renderNavContent(collapsed)}</div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        {/* Desktop & Mobile Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-card/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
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
              <span className="text-muted-foreground/50">/</span>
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

        {mobileOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="applyx-overlay-open fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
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
              className="applyx-sidebar-in relative z-50 h-full w-64 overflow-y-auto border-r border-border bg-card shadow-xl"
            >
              <div className="flex justify-end px-3 pt-3">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setMobileOpen(false);
                    mobileToggleRef.current?.focus();
                  }}
                  aria-label="Close navigation menu"
                  className="h-8 w-8 text-muted-foreground"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              {renderNavContent(false)}
            </aside>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
