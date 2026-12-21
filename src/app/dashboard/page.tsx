import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageEnter } from "@/components/motion/page-enter";
import { StaggerGroup } from "@/components/motion/reveal";
import { formatDateShort } from "@/lib/utils";
import {
  ArrowRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  FileText,
  FolderOpen,
  Globe,
  Sparkles,
  Target,
  UserCheck,
  Zap,
} from "lucide-react";

export default async function DashboardOverviewPage() {
  const user = await requirePageUser();
  let profileData: {
    fullName: string | null;
    summary: string | null;
    educations: unknown[];
    experiences: unknown[];
    projects: unknown[];
    skills: unknown[];
    resumes: unknown[];
  } | null = null;

  let applications: Array<{
    id: string;
    company: string;
    jobTitle: string;
    status: string;
    updatedAt: Date;
  }> = [];
  let matches: Array<{
    id: string;
    overallScore: number;
    job: { id: string; title: string; company: string; location: string | null };
  }> = [];
  let reminders: Array<{ id: string; title: string; dueAt: Date; applicationId: string | null }> = [];
  let awaitingApps: Array<{ id: string; company: string; jobTitle: string; status: string; updatedAt: Date }> = [];
  let aiLogs: Array<{ id: string; service: string; status: string; createdAt: Date }> = [];
  let publicJobsCount = 0;
  let jobsTodayCount = 0;
  let highMatchCount = 0;
  let totalAppsCount = 0;
  let submittedAppsCount = 0;
  let awaitingActionCount = 0;
  let interviewsCount = 0;
  let savedJobsCount = 0;
  let avgMatchScore = 0;
  let latestDiscovery: { status: string; newJobs: number; finishedAt: Date | null } | null = null;
  let dbErrorMessage: string | null = null;

  try {
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const userData = await withUserDb(user.id, async (tx) => {
      let profile = await tx.profile.findUnique({
        where: { userId: user.id },
        include: {
          educations: true,
          experiences: true,
          projects: true,
          skills: true,
          resumes: true,
        },
      });

      if (!profile) {
        await tx.profile.create({
          data: { userId: user.id, email: user.email },
        });
        profile = await tx.profile.findUnique({
          where: { userId: user.id },
          include: {
            educations: true,
            experiences: true,
            projects: true,
            skills: true,
            resumes: true,
          },
        });
      }

      const [
        apps,
        allApps,
        pendingApps,
        jobMatches,
        savedCount,
        upcomingReminders,
        logs,
        pubCount,
        todayCount,
        lastRun,
      ] = await Promise.all([
        tx.application.findMany({
          where: { userId: user.id },
          orderBy: { updatedAt: "desc" },
          take: 5,
        }),
        tx.application.findMany({
          where: { userId: user.id },
          select: { status: true },
        }),
        tx.application.findMany({
          where: {
            userId: user.id,
            status: { in: ["PREPARING", "READY_TO_APPLY", "AWAITING_SUBMISSION"] },
          },
          orderBy: { updatedAt: "desc" },
          take: 4,
          select: { id: true, company: true, jobTitle: true, status: true, updatedAt: true },
        }),
        tx.jobMatch.findMany({
          where: { userId: user.id },
          orderBy: { overallScore: "desc" },
          take: 25,
          include: { job: { select: { id: true, title: true, company: true, location: true } } },
        }),
        tx.savedJob.count({ where: { userId: user.id } }),
        tx.reminder.findMany({
          where: { userId: user.id, completed: false },
          orderBy: { dueAt: "asc" },
          take: 5,
          select: { id: true, title: true, dueAt: true, applicationId: true },
        }),
        tx.aiUsageLog.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: 5,
        }),
        tx.job.count({ where: { isPublic: true, isExpired: false } }),
        tx.job.count({ where: { isPublic: true, isExpired: false, createdAt: { gte: todayStart } } }),
        tx.discoveryRun.findFirst({
          orderBy: { startedAt: "desc" },
          select: {
            status: true,
            newJobs: true,
            finishedAt: true,
          },
        }),
      ]);
      return {
        profile,
        apps,
        allApps,
        pendingApps,
        jobMatches,
        savedCount,
        upcomingReminders,
        logs,
        pubCount,
        todayCount,
        lastRun,
      };
    });

    profileData = userData.profile;
    applications = userData.apps;
    awaitingApps = userData.pendingApps;
    totalAppsCount = userData.allApps.length;
    submittedAppsCount = userData.allApps.filter((a) =>
      ["SUBMITTED", "ASSESSMENT", "INTERVIEW", "OFFER"].includes(a.status)
    ).length;
    awaitingActionCount = userData.allApps.filter((a) =>
      ["SAVED", "INTERESTED", "PREPARING", "READY_TO_APPLY", "AWAITING_SUBMISSION"].includes(a.status)
    ).length;
    interviewsCount = userData.allApps.filter((a) => a.status === "INTERVIEW").length;
    matches = userData.jobMatches.slice(0, 4);
    highMatchCount = userData.jobMatches.filter((m) => m.overallScore >= 75).length;
    savedJobsCount = userData.savedCount;
    reminders = userData.upcomingReminders;
    aiLogs = userData.logs;
    publicJobsCount = userData.pubCount;
    jobsTodayCount = userData.todayCount;
    latestDiscovery = userData.lastRun;
    if (userData.jobMatches.length > 0) {
      avgMatchScore = Math.round(
        userData.jobMatches.reduce((acc, m) => acc + m.overallScore, 0) /
          userData.jobMatches.length
      );
    }
  } catch (err) {
    const code = (err as { code?: string })?.code ?? "UNKNOWN";
    if (code === "P2028") {
      dbErrorMessage = "Database query timed out on cold start (P2028). Refresh the page to retry.";
    } else if (code === "P1000" || code === "P1001") {
      dbErrorMessage = `Database authentication or network connectivity failed (${code}). Check DATABASE_URL.`;
    } else if (code === "P2021" || code === "42P01") {
      dbErrorMessage = `Database schema tables are missing (${code}). Run npx prisma db push.`;
    } else if (code === "42501") {
      dbErrorMessage = "Database Row-Level Security denied access (42501). Ensure prisma/rls.sql is applied.";
    } else {
      dbErrorMessage = `Database query failed (${code}). Check server logs for details.`;
    }
    logger.error("Dashboard database query failed", {
      userId: user.id,
      errorName: err instanceof Error ? err.name : "Unknown",
      errorCode: code,
      message: err instanceof Error ? err.message.replace(/postgresql:\/\/[^\s]+/gi, "[REDACTED_DB_URL]") : "Unknown",
    });
  }

  const completionChecks = [
    Boolean(profileData?.fullName),
    Boolean(profileData?.summary),
    (profileData?.educations.length ?? 0) > 0,
    (profileData?.experiences.length ?? 0) > 0 || (profileData?.projects.length ?? 0) > 0,
    (profileData?.skills.length ?? 0) > 0,
    (profileData?.resumes.length ?? 0) > 0,
  ];
  const completionPct = Math.round(
    (completionChecks.filter(Boolean).length / completionChecks.length) * 100
  );

  return (
    <div className="space-y-6">
      <PageEnter>
      <PageHeader
        title={`Welcome${profileData?.fullName ? `, ${profileData.fullName}` : ""}`}
        description="Your centralized India-first & worldwide AI job discovery and One-Click Apply workspace."
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/resumes">
                <FolderOpen className="h-4 w-4" /> Resumes ({profileData?.resumes.length ?? 0})
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/jobs">
                <Globe className="h-4 w-4" /> Discover Jobs
              </Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/dashboard/one-click-apply">
                <Zap className="h-4 w-4" /> One-Click Apply
              </Link>
            </Button>
          </>
        }
      />
      </PageEnter>

      {dbErrorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300"
        >
          {dbErrorMessage}
        </div>
      )}

      {/* Top KPI Strip */}
      <StaggerGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card data-motion-item className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
            <div>
              <CardDescription>Profile Completion</CardDescription>
              <CardTitle className="mt-1 text-2xl font-semibold tabular-nums">{completionPct}%</CardTitle>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <UserCheck className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Progress value={completionPct} />
            <Link
              href="/dashboard/profile"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              {completionPct < 100 ? "Complete profile" : "Review profile"} <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card data-motion-item className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
            <div>
              <CardDescription>Discovered Jobs</CardDescription>
              <CardTitle className="mt-1 text-2xl font-semibold tabular-nums">{publicJobsCount}</CardTitle>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Globe className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <p>
              +{jobsTodayCount} added today
              {latestDiscovery ? ` • ${latestDiscovery.status}` : ""}
            </p>
            <Link
              href="/dashboard/jobs"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Explore job feed <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card data-motion-item className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
            <div>
              <CardDescription>High-Match Roles</CardDescription>
              <CardTitle className="mt-1 text-2xl font-semibold tabular-nums">{highMatchCount}</CardTitle>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Target className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <p>Avg match {avgMatchScore}% • Saved: {savedJobsCount}</p>
            <Link
              href="/dashboard/matches"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              View career insights <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card data-motion-item className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
            <div>
              <CardDescription>Submitted / Total Apps</CardDescription>
              <CardTitle className="mt-1 text-2xl font-semibold tabular-nums">
                {submittedAppsCount} <span className="text-sm font-normal text-muted-foreground">/ {totalAppsCount}</span>
              </CardTitle>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
              <Briefcase className="h-4 w-4" />
            </span>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <p>
              Awaiting action: {awaitingActionCount} • Interviews: {interviewsCount}
            </p>
            <Link
              href="/dashboard/tracker"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Open application tracker <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>
      </StaggerGroup>

      {/* Quick Navigation Strip */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-xs">
        <span className="mr-1 text-xs font-medium text-muted-foreground">Quick access:</span>
        {[
          { href: "/dashboard/profile", label: "Profile" },
          { href: "/dashboard/resumes", label: "Resume Library" },
          { href: "/dashboard/resume-builder", label: "Resume Builder" },
          { href: "/dashboard/analyzer", label: "Job Analyzer" },
          { href: "/dashboard/tracker", label: "App Tracker" },
          { href: "/dashboard/interviews", label: "Interview Prep" },
        ].map((q) => (
          <Button key={q.href} variant="ghost" size="sm" asChild className="h-7 px-2.5 text-xs">
            <Link href={q.href}>{q.label}</Link>
          </Button>
        ))}
      </div>

      {/* Main Workspace Grid */}
      <StaggerGroup className="grid gap-6 lg:grid-cols-2">
        <Card data-motion-item>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                <CardTitle>Recommended Jobs</CardTitle>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard/jobs">Browse All</Link>
              </Button>
            </div>
            <CardDescription>Roles matched against your verified profile and skills</CardDescription>
          </CardHeader>
          <CardContent>
            {matches.length === 0 ? (
              <EmptyState
                icon={<Target className="h-5 w-5" />}
                title="No job matches calculated yet"
                description="Explore discovered roles or analyze a job description to see explainable match scores."
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/dashboard/jobs">Discover Jobs</Link>
                  </Button>
                }
              />
            ) : (
              <div className="space-y-2.5">
                {matches.map((m) => (
                  <Link
                    key={m.id}
                    href={`/dashboard/one-click-apply?jobId=${encodeURIComponent(m.job.id)}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{m.job.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {m.job.company}
                        {m.job.location ? ` • ${m.job.location}` : ""}
                      </p>
                    </div>
                    <Badge variant={m.overallScore >= 75 ? "success" : "default"} className="shrink-0">
                      {m.overallScore}% Match
                    </Badge>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card data-motion-item>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-primary" />
                <CardTitle>Recent Applications</CardTitle>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard/tracker">View Tracker</Link>
              </Button>
            </div>
            <CardDescription>Latest prepared and submitted applications</CardDescription>
          </CardHeader>
          <CardContent>
            {applications.length === 0 ? (
              <EmptyState
                icon={<Zap className="h-5 w-5" />}
                title="No applications yet"
                description="Select a job and use One-Click Apply to prepare a tailored application pack."
                action={
                  <Button size="sm" asChild>
                    <Link href="/dashboard/one-click-apply">Start One-Click Apply</Link>
                  </Button>
                }
              />
            ) : (
              <div className="space-y-2.5">
                {applications.map((app) => (
                  <Link
                    key={app.id}
                    href={`/dashboard/tracker?applicationId=${encodeURIComponent(app.id)}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{app.jobTitle}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {app.company} • Updated {formatDateShort(app.updatedAt)}
                      </p>
                    </div>
                    <Badge variant="outline" className="shrink-0">
                      {app.status.replace(/_/g, " ")}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}
            {awaitingApps.length > 0 && (
              <div className="mt-4 border-t border-border pt-3">
                <p className="mb-2 text-xs font-semibold text-muted-foreground">
                  Awaiting your action ({awaitingApps.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {awaitingApps.map((pending) => (
                    <Link
                      key={pending.id}
                      href={`/dashboard/tracker?applicationId=${encodeURIComponent(pending.id)}`}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs hover:border-primary/40"
                    >
                      <span className="truncate font-medium">{pending.company}</span>
                      <span className="text-muted-foreground">• {pending.status.replace(/_/g, " ")}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card data-motion-item>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-primary" />
                <CardTitle>Upcoming Follow-ups</CardTitle>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard/tracker">Manage</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {reminders.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="h-5 w-5" />}
                title="No pending reminders"
                description="Follow-up dates added to applications will appear here."
              />
            ) : (
              <ul className="space-y-2 text-sm">
                {reminders.map((r) => {
                  const isOverdue = r.dueAt.getTime() < Date.now();
                  const href = r.applicationId
                    ? `/dashboard/tracker?applicationId=${encodeURIComponent(r.applicationId)}`
                    : "/dashboard/tracker";
                  return (
                    <li key={r.id}>
                      <Link
                        href={href}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 transition-colors hover:border-primary/40 hover:bg-muted/40"
                      >
                        <span className="flex min-w-0 items-center gap-2 truncate">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="truncate">{r.title}</span>
                          {isOverdue && (
                            <Badge variant="destructive" className="shrink-0 text-[10px]">
                              Overdue
                            </Badge>
                          )}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatDateShort(r.dueAt)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card data-motion-item>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <CardTitle>Recent AI Activity</CardTitle>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard/settings">AI Settings</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {aiLogs.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title="No AI activity logged yet"
                description="Resume tailoring, cover letters, and interview prep requests are tracked here."
              />
            ) : (
              <ul className="space-y-2 text-sm">
                {aiLogs.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5"
                  >
                    <span className="truncate font-mono text-xs">{log.service}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={log.status === "SUCCESS" ? "success" : "destructive"}>
                        {log.status}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatDateShort(log.createdAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </StaggerGroup>
    </div>
  );
}
