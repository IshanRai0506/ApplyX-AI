import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { withUserDb } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatDateShort } from "@/lib/utils";
import {
  ArrowRight,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  FileText,
  Globe,
  Sparkles,
  Target,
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
  let reminders: Array<{ id: string; title: string; dueAt: Date }> = [];
  let aiLogs: Array<{ id: string; service: string; status: string; createdAt: Date }> = [];
  let publicJobsCount = 0;
  let jobsTodayCount = 0;
  let highMatchCount = 0;
  let submittedAppsCount = 0;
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
          take: 4,
        }),
        tx.aiUsageLog.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: 5,
        }),
        tx.job.count({ where: { isPublic: true, isExpired: false } }),
        tx.job.count({ where: { isPublic: true, isExpired: false, createdAt: { gte: todayStart } } }),
        tx.discoveryRun.findFirst({ orderBy: { startedAt: "desc" } }),
      ]);
      return {
        profile,
        apps,
        allApps,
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
    submittedAppsCount = userData.allApps.filter((a) =>
      ["SUBMITTED", "ASSESSMENT", "INTERVIEW", "OFFER"].includes(a.status)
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
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Welcome{profileData?.fullName ? `, ${profileData.fullName}` : ""}
          </h1>
          <p className="text-sm text-muted-foreground">
            Your centralized worldwide AI job search and One-Click Apply workspace.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/dashboard/jobs">
              <Globe className="h-4 w-4" /> Discover Jobs
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/dashboard/resumes">Upload Resume</Link>
          </Button>
          <Button asChild>
            <Link href="/dashboard/one-click-apply">
              <Zap className="h-4 w-4" /> One-Click Apply
            </Link>
          </Button>
        </div>
      </div>

      {dbErrorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300"
        >
          {dbErrorMessage}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Profile Completion</CardDescription>
            <CardTitle className="text-2xl">{completionPct}%</CardTitle>
          </CardHeader>
          <CardContent>
            <Progress value={completionPct} />
            <Link
              href="/dashboard/profile"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Complete profile <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Discovered Jobs (Today: +{jobsTodayCount})</CardDescription>
            <CardTitle className="text-2xl">{publicJobsCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            <p>
              {latestDiscovery
                ? `Last run: ${latestDiscovery.status} (+${latestDiscovery.newJobs} new)`
                : "Daily discovery scheduled (06:00 UTC)"}
            </p>
            <Link
              href="/dashboard/jobs"
              className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Explore feed <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>High-Match Jobs (Avg: {avgMatchScore}%)</CardDescription>
            <CardTitle className="text-2xl">{highMatchCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            <p>Saved jobs: {savedJobsCount}</p>
            <Link
              href="/dashboard/matches"
              className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              View Match Reports <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Submitted / Prepared Apps</CardDescription>
            <CardTitle className="text-2xl">
              {submittedAppsCount} / {applications.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            <p>
              Interviews: {interviewsCount} • Follow-ups: {reminders.length}
            </p>
            <Link
              href="/dashboard/tracker"
              className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Open Tracker <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Main Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <CardTitle>Recommended Jobs</CardTitle>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard/jobs">Discover Jobs</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {matches.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No job matches calculated yet. Run Worldwide Discovery or analyze a job description
                to see explainable compatibility scores.
              </div>
            ) : (
              <div className="space-y-3">
                {matches.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{m.job.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {m.job.company}
                        {m.job.location ? ` • ${m.job.location}` : ""}
                      </p>
                    </div>
                    <Badge variant={m.overallScore >= 75 ? "success" : "default"}>
                      {m.overallScore}% Match
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <CardTitle>Recent Applications</CardTitle>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard/tracker">View All</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {applications.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No applications yet. Use One-Click Apply to prepare your first tailored application
                pack.
              </div>
            ) : (
              <div className="space-y-3">
                {applications.map((app) => (
                  <div
                    key={app.id}
                    className="flex items-center justify-between rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{app.jobTitle}</p>
                      <p className="text-xs text-muted-foreground">
                        {app.company} • Updated {formatDateShort(app.updatedAt)}
                      </p>
                    </div>
                    <Badge variant="outline">{app.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <CardTitle>Upcoming Reminders</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            {reminders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No pending reminders.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {reminders.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between rounded-lg border border-border p-2.5"
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
                      {r.title}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateShort(r.dueAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <CardTitle>Recent AI Activity</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            {aiLogs.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <FileText className="h-4 w-4" />
                <span>No AI activity logged yet.</span>
              </div>
            ) : (
              <ul className="space-y-2 text-sm">
                {aiLogs.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-center justify-between rounded-lg border border-border p-2.5"
                  >
                    <span className="font-mono text-xs">{log.service}</span>
                    <div className="flex items-center gap-2">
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
      </div>
    </div>
  );
}
