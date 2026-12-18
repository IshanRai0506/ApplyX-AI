"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, formatDateShort } from "@/lib/utils";
import type { NotificationFeedItem } from "@/app/api/notifications/route";

interface NotificationsResponse {
  items: NotificationFeedItem[];
  unreadCount: number;
  overdueReminderCount: number;
  upcomingReminderCount: number;
}

export const NOTIFICATIONS_REFRESH_EVENT = "applyx:notifications-refresh";

export function triggerNotificationsRefresh() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH_EVENT));
  }
}

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<NotificationsResponse>({
    items: [],
    unreadCount: 0,
    overdueReminderCount: 0,
    upcomingReminderCount: 0,
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/notifications");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load notifications.");
        return;
      }
      setData({
        items: Array.isArray(json.items) ? json.items : [],
        unreadCount: typeof json.unreadCount === "number" ? json.unreadCount : 0,
        overdueReminderCount:
          typeof json.overdueReminderCount === "number" ? json.overdueReminderCount : 0,
        upcomingReminderCount:
          typeof json.upcomingReminderCount === "number" ? json.upcomingReminderCount : 0,
      });
    } catch {
      setError("Network error while loading notifications.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications(true);
  }, [loadNotifications]);

  useEffect(() => {
    const onRefresh = () => {
      loadNotifications(true);
    };
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, onRefresh);
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    loadNotifications(data.items.length > 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open, loadNotifications, data.items.length]);

  const handleMarkOneRead = async (notificationId: string) => {
    setBusyId(notificationId);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId }),
      });
      if (res.ok) {
        await loadNotifications(true);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (res.ok) {
        await loadNotifications(true);
      }
    } finally {
      setMarkingAll(false);
    }
  };

  const activeReminderCount = data.overdueReminderCount + data.upcomingReminderCount;

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Open notifications"
        aria-expanded={open}
        aria-controls="notification-center-panel"
        className="relative"
      >
        <Bell className="h-4 w-4" />
        {data.unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
          >
            {data.unreadCount > 99 ? "99+" : data.unreadCount}
          </span>
        )}
        {data.unreadCount === 0 && data.overdueReminderCount > 0 && (
          <span
            aria-label="Overdue reminders"
            className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-destructive"
          />
        )}
      </Button>

      {open && (
        <div
          id="notification-center-panel"
          role="dialog"
          aria-label="Notification Center"
          className="fixed inset-x-3 top-16 z-50 flex max-h-[75vh] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
              <p className="text-[11px] text-muted-foreground">
                {data.unreadCount} unread
                {activeReminderCount > 0 ? ` • ${activeReminderCount} active reminders` : ""}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={data.unreadCount === 0 || markingAll}
                onClick={handleMarkAllRead}
                className="h-7 px-2 text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {markingAll ? "Marking..." : "Mark all read"}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Refresh notifications"
                onClick={() => loadNotifications(false)}
                className="h-7 w-7"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {loading ? (
              <div className="space-y-2 p-2" data-testid="notifications-loading">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : error ? (
              <div className="m-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs">
                <p className="flex items-center gap-1.5 font-medium text-destructive">
                  <AlertCircle className="h-3.5 w-3.5" /> {error}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2 h-7 text-xs"
                  onClick={() => loadNotifications(false)}
                >
                  Retry
                </Button>
              </div>
            ) : data.items.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                <Bell className="mx-auto mb-2 h-5 w-5 opacity-50" />
                <p className="font-medium text-foreground">All caught up</p>
                <p className="mt-0.5">No notifications or upcoming reminders right now.</p>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {data.items.map((item) => {
                  const isReminder = item.type !== "NOTIFICATION";
                  const isOverdue = item.type === "REMINDER_OVERDUE";
                  const isUnreadNotif = item.type === "NOTIFICATION" && !item.read;

                  return (
                    <li
                      key={item.id}
                      className={cn(
                        "rounded-lg border p-3 transition-colors",
                        isOverdue
                          ? "border-destructive/40 bg-destructive/5"
                          : isUnreadNotif
                          ? "border-primary/30 bg-primary/5"
                          : "border-border bg-card"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={item.href}
                          onClick={() => setOpen(false)}
                          className="min-w-0 flex-1 space-y-1 focus-visible:outline-none focus-visible:underline"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isReminder ? (
                              <CalendarClock
                                className={cn(
                                  "h-3.5 w-3.5 shrink-0",
                                  isOverdue ? "text-destructive" : "text-primary"
                                )}
                              />
                            ) : (
                              <Bell className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate text-xs font-semibold text-foreground">
                              {item.title}
                            </span>
                            {isOverdue && (
                              <Badge variant="destructive" className="text-[10px]">
                                Overdue
                              </Badge>
                            )}
                            {item.type === "REMINDER_UPCOMING" && (
                              <Badge variant="outline" className="text-[10px]">
                                Upcoming
                              </Badge>
                            )}
                            {isUnreadNotif && (
                              <Badge className="text-[10px]">Unread</Badge>
                            )}
                          </div>
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {item.message}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {isReminder ? "Due " : ""}
                            {formatDateShort(item.timestamp)}
                          </p>
                        </Link>

                        {isUnreadNotif && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label="Mark notification as read"
                            disabled={busyId === item.recordId}
                            onClick={() => handleMarkOneRead(item.recordId)}
                            className="h-7 w-7 shrink-0"
                            title="Mark as read"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
