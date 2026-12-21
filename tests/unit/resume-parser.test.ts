import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractResumeText, parseResumeLocally, validateResumeFile } from "@/services/resume/parser";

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

describe("extractResumeText & modern PDF compatibility", () => {
  async function createSamplePdf(useObjectStreams: boolean): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText("Alex Rivera | alex.rivera@example.com | TypeScript React PostgreSQL Node.js", {
      x: 50,
      y: 720,
      size: 11,
      font,
    });
    return Buffer.from(await doc.save({ useObjectStreams }));
  }

  it("extracts text and parsed fields from PDFs with compressed object streams", async () => {
    const buf = await createSamplePdf(true);
    const extracted = await extractResumeText(buf, "pdf");
    expect(extracted.text).toContain("Alex Rivera");
    expect(extracted.text).toContain("alex.rivera@example.com");

    const parsed = parseResumeLocally(extracted.text);
    expect(parsed.email).toBe("alex.rivera@example.com");
    expect(parsed.skills.technical).toEqual(
      expect.arrayContaining(["TypeScript", "React", "PostgreSQL"])
    );
  });

  it("extracts text from ordinary uncompressed PDFs", async () => {
    const buf = await createSamplePdf(false);
    const extracted = await extractResumeText(buf, "pdf");
    expect(extracted.text).toContain("Alex Rivera");
    expect(extracted.isScannedPdf).toBe(false);
  });

  it("rejects malformed PDFs cleanly without crashing", async () => {
    const bad = Buffer.from("%PDF-1.4\ncorrupt-stream-data%%EOF");
    await expect(extractResumeText(bad, "pdf")).rejects.toThrow();
  });
});
