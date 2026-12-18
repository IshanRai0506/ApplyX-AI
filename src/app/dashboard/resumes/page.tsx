"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { PageHeader } from "@/components/dashboard/page-header";
import { formatDateShort } from "@/lib/utils";
import { CheckCircle2, Download, Eye, FileUp, Pencil, RefreshCw, Star, Trash2 } from "lucide-react";

interface ResumeItem {
  id: string;
  title: string;
  fileName: string | null;
  fileMimeType?: string | null;
  parseStatus: string;
  parseError: string | null;
  extractedText?: string | null;
  isMaster: boolean;
  isVerified: boolean;
  parsedData: Record<string, unknown> | null;
  createdAt: string;
}

export default function ResumesPage() {
  const { toast } = useToast();
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [reviewingResume, setReviewingResume] = useState<ResumeItem | null>(null);
  const [previewData, setPreviewData] = useState<{ resume: ResumeItem; signedUrl: string | null } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editSkills, setEditSkills] = useState("");

  const openReview = (resume: ResumeItem) => {
    setReviewingResume(resume);
    const parsed = resume.parsedData ?? {};
    setEditFullName(typeof parsed.fullName === "string" ? parsed.fullName : "");
    setEditEmail(typeof parsed.email === "string" ? parsed.email : "");
    setEditPhone(typeof parsed.phone === "string" ? parsed.phone : "");
    setEditLocation(typeof parsed.location === "string" ? parsed.location : "");
    setEditSummary(typeof parsed.summary === "string" ? parsed.summary : "");
    const rawSkills = Array.isArray(parsed.skills)
      ? parsed.skills
          .map((s) => (typeof s === "string" ? s : (s as { name?: string })?.name ?? ""))
          .filter(Boolean)
      : [];
    setEditSkills(rawSkills.join(", "));
  };

  const loadResumes = async () => {
    const res = await fetch("/api/resumes");
    if (res.ok) {
      const data = await res.json();
      setResumes(data.resumes ?? []);
    }
  };

  useEffect(() => {
    loadResumes();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setUploadProgress(25);
    const timer = setInterval(() => {
      setUploadProgress((p) => (p < 85 ? p + 15 : p));
    }, 400);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (title.trim()) formData.append("title", title.trim());

      const res = await fetch("/api/resumes", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Upload failed", description: data.error, variant: "error" });
        return;
      }

      toast({
        title: "Resume uploaded",
        description: data.warning ?? "Extracted and ready for your verification.",
        variant: "success",
      });
      setSelectedFile(null);
      setTitle("");
      await loadResumes();
      if (data.resume?.parsedData) {
        openReview(data.resume);
      }
    } finally {
      clearInterval(timer);
      setUploadProgress(0);
      setUploading(false);
    }
  };

  const handleApproveParsed = async (resume: ResumeItem) => {
    if (!resume.parsedData) return;
    const mergedPayload = {
      ...resume.parsedData,
      fullName: editFullName.trim() || undefined,
      email: editEmail.trim() || undefined,
      phone: editPhone.trim() || undefined,
      location: editLocation.trim() || undefined,
      summary: editSummary.trim() || undefined,
      skills: editSkills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    };
    const res = await fetch(`/api/resumes/${resume.id}/apply-parsed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mergedPayload),
    });
    if (res.ok) {
      toast({ title: "Verified info saved to Master Profile!", variant: "success" });
      setReviewingResume(null);
      await loadResumes();
    } else {
      toast({ title: "Failed to apply parsed data", variant: "error" });
    }
  };

  const handleDownload = async (id: string) => {
    const res = await fetch(`/api/resumes/${id}`);
    const data = await res.json();
    if (data.signedUrl) {
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } else {
      toast({
        title: "Signed URL unavailable",
        description: "Configure Supabase Storage to download raw uploaded files.",
        variant: "error",
      });
    }
  };

  const handleDelete = async (resume: ResumeItem) => {
    const confirmed = window.confirm(
      `Delete "${resume.title}"? This will permanently remove the original file from private storage.`
    );
    if (!confirmed) return;
    const res = await fetch(`/api/resumes/${resume.id}`, { method: "DELETE" });
    if (res.ok) {
      toast({ title: "Resume deleted", variant: "success" });
      await loadResumes();
    } else {
      toast({ title: "Could not delete resume", variant: "error" });
    }
  };

  const handlePreview = async (resume: ResumeItem) => {
    const res = await fetch(`/api/resumes/${resume.id}`);
    if (!res.ok) {
      toast({ title: "Could not load preview", variant: "error" });
      return;
    }
    const data = await res.json();
    setPreviewData({ resume: data.resume ?? resume, signedUrl: data.signedUrl ?? null });
  };

  const handleRenameSubmit = async (id: string) => {
    const trimmed = renameTitle.trim();
    if (!trimmed) return;
    const res = await fetch(`/api/resumes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: trimmed }),
    });
    if (res.ok) {
      toast({ title: "Resume renamed", variant: "success" });
      setRenamingId(null);
      await loadResumes();
    } else {
      toast({ title: "Rename failed", variant: "error" });
    }
  };

  const triggerReplace = (resume: ResumeItem) => {
    const confirmed = window.confirm(
      `Replace the file for "${resume.title}"? Your original file will be preserved if the upload fails.`
    );
    if (!confirmed) return;
    replaceTargetIdRef.current = resume.id;
    replaceInputRef.current?.click();
  };

  const handleReplaceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replaceTargetIdRef.current;
    e.target.value = "";
    if (!file || !targetId) return;

    setReplacingId(targetId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/resumes/${targetId}/replace`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Replace failed", description: data.error, variant: "error" });
        return;
      }
      toast({
        title: "Resume replaced",
        description: data.warning ?? "File replaced and re-parsed safely.",
        variant: "success",
      });
      await loadResumes();
    } finally {
      setReplacingId(null);
      replaceTargetIdRef.current = null;
    }
  };

  const handleSetDefault = async (id: string) => {
    const res = await fetch(`/api/resumes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isMaster: true }),
    });
    if (res.ok) {
      toast({ title: "Default resume updated", variant: "success" });
      await loadResumes();
    } else {
      toast({ title: "Could not update default resume", variant: "error" });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume Library"
        description="Upload PDF or DOCX resumes to private storage, review extracted fields, and verify them before saving to your profile."
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/profile">Profile</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/resume-builder">Resume Builder</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/tracker">App Tracker</Link>
            </Button>
          </>
        }
      />

      <AiConsentBanner />

      <Card>
        <CardHeader>
          <CardTitle>Upload Resume (PDF or DOCX, max 10 MB)</CardTitle>
          <CardDescription>
            Scanned PDFs without embedded text will be flagged clearly rather than guessed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-3">
            <Input
              placeholder="Resume label (e.g., SWE 2026)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Input
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              required
            />
            <Button type="submit" disabled={uploading || !selectedFile}>
              <FileUp className="h-4 w-4" /> {uploading ? "Processing..." : "Upload & Parse"}
            </Button>
          </form>
          {uploading && (
            <div className="mt-3 space-y-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Uploading to private storage &amp; parsing resume...</span>
                <span>{uploadProgress || 65}%</span>
              </div>
              <Progress value={uploadProgress || 65} />
            </div>
          )}
          <input
            ref={replaceInputRef}
            type="file"
            className="hidden"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleReplaceFileChange}
          />
        </CardContent>
      </Card>

      {reviewingResume && reviewingResume.parsedData && (
        <Card className="border-indigo-500/50">
          <CardHeader>
            <CardTitle>Review Parsed Information — {reviewingResume.title}</CardTitle>
            <CardDescription>
              Verify extracted details before approving them into your Master Candidate Profile.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder="Full Name"
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
              />
              <Input
                placeholder="Email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
              <Input
                placeholder="Phone"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
              />
              <Input
                placeholder="Location"
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
              />
            </div>
            <Textarea
              rows={3}
              placeholder="Professional summary"
              value={editSummary}
              onChange={(e) => setEditSummary(e.target.value)}
            />
            <Input
              placeholder="Skills (comma-separated)"
              value={editSkills}
              onChange={(e) => setEditSkills(e.target.value)}
            />
            <details className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                View raw extracted JSON
              </summary>
              <pre className="mt-2 max-h-56 overflow-auto">
                {JSON.stringify(reviewingResume.parsedData, null, 2)}
              </pre>
            </details>
            <div className="flex gap-2">
              <Button onClick={() => handleApproveParsed(reviewingResume)}>
                <CheckCircle2 className="h-4 w-4" /> Approve &amp; Save to Profile
              </Button>
              <Button variant="outline" onClick={() => setReviewingResume(null)}>
                Dismiss
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {resumes.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No resumes uploaded yet. Upload your first PDF or DOCX above.
            </CardContent>
          </Card>
        ) : (
          resumes.map((r) => (
            <Card key={r.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    {renamingId === r.id ? (
                      <div className="flex items-center gap-2">
                        <Input
                          value={renameTitle}
                          onChange={(e) => setRenameTitle(e.target.value)}
                          className="h-8 text-sm"
                        />
                        <Button size="sm" onClick={() => handleRenameSubmit(r.id)}>
                          Save
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setRenamingId(null)}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <CardTitle>{r.title}</CardTitle>
                    )}
                    <CardDescription>
                      {r.fileName} • Uploaded {formatDateShort(r.createdAt)}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.isMaster && <Badge variant="default">Default</Badge>}
                    <Badge variant={r.isVerified ? "success" : "warning"}>{r.parseStatus}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.parseError && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">{r.parseError}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {r.parsedData && !r.isVerified && (
                    <Button size="sm" onClick={() => openReview(r)}>
                      Review Parsed Info
                    </Button>
                  )}
                  {!r.isMaster && (
                    <Button size="sm" variant="outline" onClick={() => handleSetDefault(r.id)}>
                      <Star className="h-3.5 w-3.5" /> Set as Default
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => handlePreview(r)}>
                    <Eye className="h-3.5 w-3.5" /> Preview
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleDownload(r.id)}>
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRenamingId(r.id);
                      setRenameTitle(r.title);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Rename
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={replacingId === r.id}
                    onClick={() => triggerReplace(r)}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${replacingId === r.id ? "animate-spin" : ""}`} />
                    {replacingId === r.id ? "Replacing..." : "Replace"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(r)}
                    className="text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Dialog open={Boolean(previewData)} onOpenChange={(open) => !open && setPreviewData(null)}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          {previewData && (
            <>
              <DialogHeader>
                <DialogTitle>{previewData.resume.title}</DialogTitle>
                <DialogDescription>
                  {previewData.resume.fileName} • {previewData.resume.parseStatus}
                </DialogDescription>
              </DialogHeader>
              {previewData.signedUrl &&
              (previewData.resume.fileMimeType === "application/pdf" ||
                previewData.resume.fileName?.toLowerCase().endsWith(".pdf")) ? (
                <iframe
                  title="Resume PDF Preview"
                  src={previewData.signedUrl}
                  className="h-[60vh] w-full rounded-lg border border-border"
                />
              ) : (
                <div className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-4 text-xs leading-relaxed">
                  {previewData.resume.extractedText ||
                    "No extracted text preview available. Use Download to open the original file."}
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
