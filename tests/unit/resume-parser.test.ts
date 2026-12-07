import { describe, expect, it } from "vitest";
import { validateResumeFile } from "@/services/resume/parser";

describe("validateResumeFile", () => {
  it("accepts a valid PDF with %PDF signature", () => {
    const buf = Buffer.from("%PDF-1.4 sample content");
    const res = validateResumeFile("resume.pdf", "application/pdf", buf);
    expect(res).toEqual({ valid: true, fileType: "pdf" });
  });

  it("accepts a valid DOCX with PK signature", () => {
    const buf = Buffer.from("PK\x03\x04 sample docx");
    const res = validateResumeFile(
      "resume.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buf
    );
    expect(res).toEqual({ valid: true, fileType: "docx" });
  });

  it("rejects spoofed PDF files lacking %PDF magic bytes", () => {
    const buf = Buffer.from("MZ executable bytes");
    const res = validateResumeFile("malware.pdf", "application/pdf", buf);
    expect(res.valid).toBe(false);
    expect(res.error).toContain("Invalid PDF file signature");
  });

  it("rejects unsupported extensions and empty files", () => {
    expect(validateResumeFile("notes.txt", "text/plain", Buffer.from("hello")).valid).toBe(false);
    expect(validateResumeFile("empty.pdf", "application/pdf", Buffer.alloc(0)).valid).toBe(false);
  });
});
