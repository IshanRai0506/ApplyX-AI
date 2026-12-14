"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { AiConsentBanner } from "@/components/ai/ai-consent-banner";
import { formatDateShort } from "@/lib/utils";
import { CheckCircle2, Download, FileUp, Star, Trash2 } from "lucide-react";

interface ResumeItem {
  id: string;
  title: string;
  fileName: string | null;
  parseStatus: string;
  parseError: string | null;
  isMaster: boolean;
  isVerified: boolean;
  parsedData: Record<string, unknown> | null;
  createdAt: string;
}

export default function ResumesPage() {
  const { toast } = useToast();
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [reviewingResume, setReviewingResume] = useState<ResumeItem | null>(null);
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

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/resumes/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast({ title: "Resume deleted", variant: "success" });
      await loadResumes();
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
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Resumes</h1>
        <p className="text-sm text-muted-foreground">
          Upload PDF or DOCX resumes to private storage, review extracted fields, and verify them
          before saving to your profile.
        </p>
      </div>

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
                  <div>
                    <CardTitle>{r.title}</CardTitle>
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
                  <Button size="sm" variant="outline" onClick={() => handleDownload(r.id)}>
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(r.id)}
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
    </div>
  );
}
