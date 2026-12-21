"use client";

import React, { useCallback, useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Bell,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  History,
  MessageSquareText,
  Pencil,
  Plus,
  RefreshCw,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { triggerNotificationsRefresh } from "@/components/dashboard/notification-center";
import { formatDateShort, isSafeHttpUrl } from "@/lib/utils";

export interface ApplicationNoteRecord {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationEventRecord {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  summary: string;
  createdAt: string;
}

export interface ApplicationReminderRecord {
  id: string;
  title: string;
  description: string | null;
  dueAt: string;
  completed: boolean;
  createdAt: string;
}

export interface ApplicationAnswerRecord {
  id: string;
  question: string;
  answer: string;
  createdAt: string;
}

export interface ApplicationDetailRecord {
  id: string;
  company: string;
  jobTitle: string;
  status: string;
  method: string;
  applicationUrl: string | null;
  userConfirmed: boolean;
  submittedAt: string | null;
  interviewAt: string | null;
  recruiterName: string | null;
  recruiterEmail: string | null;
  createdAt: string;
  updatedAt: string;
  job: {
    id: string;
    title: string;
    company: string;
    location: string | null;
    remoteType: string | null;
    sourceName: string;
    applyUrl: string | null;
  } | null;
  resumeVersion: {
    id: string;
    title: string;
    targetRole: string | null;
    templateId: string;
    summary: string | null;
    createdAt: string;
  } | null;
  coverLetter: {
    id: string;
    title: string;
    tone: string;
    content: string;
    createdAt: string;
  } | null;
  notes: ApplicationNoteRecord[];
  answers: ApplicationAnswerRecord[];
  events: ApplicationEventRecord[];
  reminders: ApplicationReminderRecord[];
}

interface ApplicationDetailDrawerProps {
  applicationId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  statusOptions: string[];
  onStatusChange: (
    app: { id: string; userConfirmed: boolean },
    nextStatus: string
  ) => Promise<void>;
  onUpdated: () => Promise<void>;
}

export function ApplicationDetailDrawer({
  applicationId,
  open,
  onOpenChange,
  statusOptions,
  onStatusChange,
  onUpdated,
}: ApplicationDetailDrawerProps) {
  const { toast } = useToast();
  const [detail, setDetail] = useState<ApplicationDetailRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");

  // Notes state
  const [newNote, setNewNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);

  // Reminders state
  const [reminderTitle, setReminderTitle] = useState("");
  const [reminderDescription, setReminderDescription] = useState("");
  const [reminderDueAt, setReminderDueAt] = useState("");
  const [savingReminder, setSavingReminder] = useState(false);
  const [busyReminderId, setBusyReminderId] = useState<string | null>(null);

  const loadDetail = useCallback(async (silent = false) => {
    if (!applicationId) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/applications/${applicationId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to load application details.");
        setDetail(null);
        return;
      }
      setDetail(data.application ?? null);
    } catch {
      setError("Network error while loading application details.");
      setDetail(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    if (open && applicationId) {
      setActiveTab("overview");
      setEditingNoteId(null);
      setEditingContent("");
      loadDetail();
    } else if (!open) {
      setDetail(null);
      setError(null);
    }
  }, [open, applicationId, loadDetail]);

  const handleDrawerStatusChange = async (nextStatus: string) => {
    if (!detail) return;
    await onStatusChange(
      { id: detail.id, userConfirmed: detail.userConfirmed },
      nextStatus
    );
    await loadDetail(true);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newNote.trim()) return;
    setSavingNote(true);
    try {
      const res = await fetch(`/api/applications/${detail.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: newNote.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: "Could not save note",
          description: data.error ?? "Please try again.",
          variant: "error",
        });
        return;
      }
      setNewNote("");
      toast({ title: "Note added", variant: "success" });
      await loadDetail(true);
      await onUpdated();
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveEditNote = async (noteId: string) => {
    if (!detail || !editingContent.trim()) return;
    setBusyNoteId(noteId);
    try {
      const res = await fetch(`/api/applications/${detail.id}/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: editingContent.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: "Could not update note",
          description: data.error ?? "Please try again.",
          variant: "error",
        });
        return;
      }
      setEditingNoteId(null);
      setEditingContent("");
      toast({ title: "Note updated", variant: "success" });
      await loadDetail(true);
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!detail) return;
    setBusyNoteId(noteId);
    try {
      const res = await fetch(`/api/applications/${detail.id}/notes/${noteId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: "Could not delete note",
          description: data.error ?? "Please try again.",
          variant: "error",
        });
        return;
      }
      toast({ title: "Note deleted", variant: "success" });
      await loadDetail(true);
    } finally {
      setBusyNoteId(null);
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !reminderTitle.trim() || !reminderDueAt) return;
    const parsedDate = new Date(reminderDueAt);
    if (Number.isNaN(parsedDate.getTime())) {
      toast({ title: "Invalid due date/time", variant: "error" });
      return;
    }

    setSavingReminder(true);
    try {
      const res = await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: detail.id,
          title: reminderTitle.trim(),
          description: reminderDescription.trim() || null,
          dueAt: parsedDate.toISOString(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: "Could not create reminder",
          description: data.error ?? "Please try again.",
          variant: "error",
        });
        return;
      }
      setReminderTitle("");
      setReminderDescription("");
      setReminderDueAt("");
      toast({ title: "Reminder scheduled", variant: "success" });
      await loadDetail(true);
      await onUpdated();
      triggerNotificationsRefresh();
    } finally {
      setSavingReminder(false);
    }
  };

  const handleToggleReminder = async (reminder: ApplicationReminderRecord) => {
    setBusyReminderId(reminder.id);
    try {
      const res = await fetch("/api/reminders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: reminder.id,
          completed: !reminder.completed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: "Could not update reminder",
          description: data.error ?? "Please try again.",
          variant: "error",
        });
        return;
      }
      toast({
        title: !reminder.completed ? "Reminder completed" : "Reminder reopened",
        variant: "success",
      });
      await loadDetail(true);
      triggerNotificationsRefresh();
    } finally {
      setBusyReminderId(null);
    }
  };

  const handleDeleteReminder = async (reminderId: string) => {
    setBusyReminderId(reminderId);
    try {
      const res = await fetch(`/api/reminders?id=${encodeURIComponent(reminderId)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: "Could not delete reminder",
          description: data.error ?? "Please try again.",
          variant: "error",
        });
        return;
      }
      toast({ title: "Reminder deleted", variant: "success" });
      await loadDetail(true);
      triggerNotificationsRefresh();
    } finally {
      setBusyReminderId(null);
    }
  };

  const externalUrl =
    (isSafeHttpUrl(detail?.applicationUrl) && detail?.applicationUrl) ||
    (isSafeHttpUrl(detail?.job?.applyUrl) && detail?.job?.applyUrl) ||
    null;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs data-[state=open]:animate-in data-[state=closed]:animate-out" />
        <DialogPrimitive.Content
          aria-describedby="application-drawer-description"
          className="fixed inset-0 z-50 flex flex-col bg-card shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:w-full sm:max-w-2xl sm:border-l sm:border-border"
        >
          {/* Sticky Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
            <div className="min-w-0 flex-1 space-y-1">
              <DialogPrimitive.Title className="truncate text-lg font-semibold text-foreground">
                {detail ? detail.jobTitle : "Application Details"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description
                id="application-drawer-description"
                className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
              >
                {detail ? (
                  <>
                    <span className="font-medium text-foreground">{detail.company}</span>
                    <span>•</span>
                    <Badge variant="outline">{detail.status.replace(/_/g, " ")}</Badge>
                    {detail.submittedAt && (
                      <span>Submitted {formatDateShort(detail.submittedAt)}</span>
                    )}
                  </>
                ) : (
                  "Inspect linked materials, notes, reminders, and status history."
                )}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Close application drawer"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {loading ? (
              <div className="space-y-4" data-testid="drawer-loading">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : error ? (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
                <p className="font-medium text-destructive">{error}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() => loadDetail()}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </Button>
              </div>
            ) : !detail ? null : (
              <div className="space-y-5">
                {/* Status & External Link Bar */}
                <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-1 items-center gap-2">
                    <Label htmlFor="drawer-status-select" className="shrink-0 text-xs">
                      Status
                    </Label>
                    <Select
                      id="drawer-status-select"
                      value={detail.status}
                      onChange={(e) => handleDrawerStatusChange(e.target.value)}
                      options={statusOptions.map((s) => ({
                        value: s,
                        label: s.replace(/_/g, " "),
                      }))}
                    />
                  </div>
                  {externalUrl && (
                    <Button type="button" size="sm" variant="outline" asChild>
                      <a href={externalUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" /> Open Posting
                      </a>
                    </Button>
                  )}
                </div>

                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                  <TabsList className="grid w-full grid-cols-4">
                    <TabsTrigger value="overview" className="text-xs sm:text-sm">
                      Overview
                    </TabsTrigger>
                    <TabsTrigger value="notes" className="text-xs sm:text-sm">
                      Notes ({detail.notes.length})
                    </TabsTrigger>
                    <TabsTrigger value="reminders" className="text-xs sm:text-sm">
                      Reminders ({detail.reminders.length})
                    </TabsTrigger>
                    <TabsTrigger value="history" className="text-xs sm:text-sm">
                      History ({detail.events.length})
                    </TabsTrigger>
                  </TabsList>

                  {/* Overview Tab */}
                  <TabsContent value="overview" className="space-y-4">
                    <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
                      <h3 className="flex items-center gap-2 font-semibold">
                        <Briefcase className="h-4 w-4 text-primary" /> Application Summary
                      </h3>
                      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                        <div>
                          <span className="font-medium text-foreground">Method:</span>{" "}
                          {detail.method.replace(/_/g, " ")}
                        </div>
                        <div>
                          <span className="font-medium text-foreground">Created:</span>{" "}
                          {formatDateShort(detail.createdAt)}
                        </div>
                        <div>
                          <span className="font-medium text-foreground">Updated:</span>{" "}
                          {formatDateShort(detail.updatedAt)}
                        </div>
                        <div>
                          <span className="font-medium text-foreground">Confirmed:</span>{" "}
                          {detail.userConfirmed ? "Yes" : "No"}
                        </div>
                        {detail.recruiterName && (
                          <div>
                            <span className="font-medium text-foreground">Recruiter:</span>{" "}
                            {detail.recruiterName}
                          </div>
                        )}
                        {detail.recruiterEmail && (
                          <div>
                            <span className="font-medium text-foreground">Email:</span>{" "}
                            {detail.recruiterEmail}
                          </div>
                        )}
                      </div>
                    </div>

                    {detail.job && (
                      <div className="rounded-xl border border-border p-4 space-y-1.5 text-sm">
                        <h3 className="font-semibold">Linked Job</h3>
                        <p className="font-medium">{detail.job.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {detail.job.company}
                          {detail.job.location ? ` • ${detail.job.location}` : ""}
                          {detail.job.remoteType ? ` • ${detail.job.remoteType}` : ""}
                          {` • Source: ${detail.job.sourceName}`}
                        </p>
                      </div>
                    )}

                    <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
                      <h3 className="flex items-center gap-2 font-semibold">
                        <FileText className="h-4 w-4 text-primary" /> Tailored Resume Version
                      </h3>
                      {detail.resumeVersion ? (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{detail.resumeVersion.title}</span>
                            <Badge variant="outline">{detail.resumeVersion.templateId}</Badge>
                          </div>
                          {detail.resumeVersion.targetRole && (
                            <p className="text-xs text-muted-foreground">
                              Target role: {detail.resumeVersion.targetRole}
                            </p>
                          )}
                          {detail.resumeVersion.summary && (
                            <p className="mt-2 whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                              {detail.resumeVersion.summary}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No tailored resume version linked to this application yet.
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
                      <h3 className="font-semibold">Cover Letter</h3>
                      {detail.coverLetter ? (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{detail.coverLetter.title}</span>
                            <Badge variant="outline">{detail.coverLetter.tone}</Badge>
                          </div>
                          <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                            {detail.coverLetter.content}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No cover letter linked to this application yet.
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
                      <h3 className="flex items-center gap-2 font-semibold">
                        <MessageSquareText className="h-4 w-4 text-primary" /> Prepared Answers (
                        {detail.answers.length})
                      </h3>
                      {detail.answers.length > 0 ? (
                        <div className="space-y-2.5">
                          {detail.answers.map((ans) => (
                            <div key={ans.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                              <p className="font-medium text-foreground">{ans.question}</p>
                              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                                {ans.answer}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No prepared application answers recorded yet.
                        </p>
                      )}
                    </div>
                  </TabsContent>

                  {/* Notes Tab */}
                  <TabsContent value="notes" className="space-y-4">
                    <form onSubmit={handleAddNote} className="space-y-2.5">
                      <Label htmlFor="new-application-note">Add Note</Label>
                      <Textarea
                        id="new-application-note"
                        placeholder="Record interview feedback, recruiter details, or next steps..."
                        rows={3}
                        value={newNote}
                        onChange={(e) => setNewNote(e.target.value)}
                      />
                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={savingNote || !newNote.trim()}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {savingNote ? "Saving..." : "Add Note"}
                        </Button>
                      </div>
                    </form>

                    {detail.notes.length === 0 ? (
                      <EmptyState
                        icon={<StickyNote className="h-5 w-5" />}
                        title="No notes yet"
                        description="Add private notes for this application above."
                      />
                    ) : (
                      <div className="space-y-3">
                        {detail.notes.map((note) => {
                          const isEditing = editingNoteId === note.id;
                          const isBusy = busyNoteId === note.id;
                          return (
                            <div
                              key={note.id}
                              className="rounded-xl border border-border p-3.5 space-y-2"
                            >
                              {isEditing ? (
                                <div className="space-y-2">
                                  <Textarea
                                    rows={3}
                                    value={editingContent}
                                    onChange={(e) => setEditingContent(e.target.value)}
                                  />
                                  <div className="flex justify-end gap-2">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setEditingNoteId(null);
                                        setEditingContent("");
                                      }}
                                    >
                                      Cancel
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={isBusy || !editingContent.trim()}
                                      onClick={() => handleSaveEditNote(note.id)}
                                    >
                                      {isBusy ? "Saving..." : "Save"}
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <p className="whitespace-pre-wrap text-sm text-foreground">
                                    {note.content}
                                  </p>
                                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span>Updated {formatDateShort(note.updatedAt)}</span>
                                    <div className="flex items-center gap-1">
                                      <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Edit note"
                                        disabled={isBusy}
                                        onClick={() => {
                                          setEditingNoteId(note.id);
                                          setEditingContent(note.content);
                                        }}
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        aria-label="Delete note"
                                        disabled={isBusy}
                                        onClick={() => handleDeleteNote(note.id)}
                                      >
                                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                      </Button>
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TabsContent>

                  {/* Reminders Tab */}
                  <TabsContent value="reminders" className="space-y-4">
                    <form
                      onSubmit={handleAddReminder}
                      className="space-y-3 rounded-xl border border-border p-3.5"
                    >
                      <h3 className="text-sm font-semibold">Schedule Follow-up Reminder</h3>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="reminder-title">Title</Label>
                          <Input
                            id="reminder-title"
                            required
                            placeholder="Follow up with recruiter"
                            value={reminderTitle}
                            onChange={(e) => setReminderTitle(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="reminder-due-at">Due Date &amp; Time</Label>
                          <Input
                            id="reminder-due-at"
                            type="datetime-local"
                            required
                            value={reminderDueAt}
                            onChange={(e) => setReminderDueAt(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="reminder-description">Description (optional)</Label>
                        <Input
                          id="reminder-description"
                          placeholder="Send polite check-in email"
                          value={reminderDescription}
                          onChange={(e) => setReminderDescription(e.target.value)}
                        />
                      </div>
                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={savingReminder || !reminderTitle.trim() || !reminderDueAt}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {savingReminder ? "Scheduling..." : "Add Reminder"}
                        </Button>
                      </div>
                    </form>

                    {detail.reminders.length === 0 ? (
                      <EmptyState
                        icon={<Bell className="h-5 w-5" />}
                        title="No reminders scheduled"
                        description="Schedule follow-ups or interview prep reminders above."
                      />
                    ) : (
                      <div className="space-y-2.5">
                        {detail.reminders.map((rem) => {
                          const isBusy = busyReminderId === rem.id;
                          const isOverdue =
                            !rem.completed && new Date(rem.dueAt).getTime() < Date.now();
                          return (
                            <div
                              key={rem.id}
                              className="flex items-start justify-between gap-3 rounded-xl border border-border p-3.5"
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label={
                                    rem.completed
                                      ? "Mark reminder incomplete"
                                      : "Mark reminder complete"
                                  }
                                  onClick={() => handleToggleReminder(rem)}
                                  className="mt-0.5 rounded text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <CheckCircle2
                                    className={`h-4 w-4 ${
                                      rem.completed ? "text-emerald-600" : ""
                                    }`}
                                  />
                                </button>
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p
                                      className={`text-sm font-medium ${
                                        rem.completed ? "line-through text-muted-foreground" : ""
                                      }`}
                                    >
                                      {rem.title}
                                    </p>
                                    {isOverdue && (
                                      <Badge variant="destructive" className="text-[10px]">
                                        Overdue
                                      </Badge>
                                    )}
                                  </div>
                                  {rem.description && (
                                    <p className="text-xs text-muted-foreground">
                                      {rem.description}
                                    </p>
                                  )}
                                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <CalendarClock className="h-3 w-3" />
                                    Due {formatDateShort(rem.dueAt)}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label="Delete reminder"
                                disabled={isBusy}
                                onClick={() => handleDeleteReminder(rem.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TabsContent>

                  {/* History Tab */}
                  <TabsContent value="history" className="space-y-3">
                    {detail.events.length === 0 ? (
                      <EmptyState
                        icon={<History className="h-5 w-5" />}
                        title="No status history recorded"
                        description="Status transitions and submission confirmations will appear here."
                      />
                    ) : (
                      <div className="space-y-3">
                        {detail.events.map((event) => (
                          <div
                            key={event.id}
                            className="rounded-xl border border-border p-3.5 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {event.fromStatus && (
                                  <>
                                    <Badge variant="outline" className="text-[10px]">
                                      {event.fromStatus.replace(/_/g, " ")}
                                    </Badge>
                                    <span className="text-xs text-muted-foreground">→</span>
                                  </>
                                )}
                                <Badge className="text-[10px]">
                                  {event.toStatus.replace(/_/g, " ")}
                                </Badge>
                              </div>
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Clock className="h-3 w-3" />
                                {formatDateShort(event.createdAt)}
                              </span>
                            </div>
                            <p className="text-sm text-foreground">{event.summary}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
