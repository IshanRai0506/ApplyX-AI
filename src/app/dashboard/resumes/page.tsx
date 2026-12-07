"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { formatDateShort } from "@/lib/utils";
import { CheckCircle2, Download, FileUp, Trash2 } from "lucide-react";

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
        setReviewingResume(data.resume);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleApproveParsed = async (resume: ResumeItem) => {
    if (!resume.parsedData) return;
    const res = await fetch(`/api/resumes/${resume.id}/apply-parsed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(resume.parsedData),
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Resumes</h1>
        <p className="text-sm text-muted-foreground">
          Upload PDF or DOCX resumes to private storage, review extracted fields, and verify them
          before saving to your profile.
        </p>
      </div>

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
            <pre className="max-h-72 overflow-auto rounded-lg bg-muted p-4 text-xs">
              {JSON.stringify(reviewingResume.parsedData, null, 2)}
            </pre>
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
                  <Badge variant={r.isVerified ? "success" : "warning"}>{r.parseStatus}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {r.parseError && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">{r.parseError}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {r.parsedData && !r.isVerified && (
                    <Button size="sm" onClick={() => setReviewingResume(r)}>
                      Review Parsed Info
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
