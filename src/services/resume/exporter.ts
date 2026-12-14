import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import type { TailoredResumeContent } from "@/lib/validations/ai";

export type ResumeTemplateId =
  | "ats-minimal"
  | "professional"
  | "modern-professional"
  | "software-engineer"
  | "graduate-fresher";

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if ((current + " " + word).trim().length > maxChars) {
      if (current) lines.push(current.trim());
      current = word;
    } else {
      current = (current + " " + word).trim();
    }
  }
  if (current) lines.push(current.trim());
  return lines;
}

export async function exportResumeToPdf(
  content: TailoredResumeContent,
  templateId: ResumeTemplateId
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  let page = pdfDoc.addPage([612, 792]); // US Letter
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const accentColor =
    templateId === "modern-professional"
      ? rgb(0.31, 0.27, 0.9) // Indigo
      : templateId === "software-engineer"
      ? rgb(0.15, 0.39, 0.92) // Electric Blue
      : rgb(0.06, 0.09, 0.16); // Charcoal

  let y = 748;
  const left = 48;
  const lineHeight = 14;

  const ensureSpace = (needed: number) => {
    if (y - needed < 48) {
      page = pdfDoc.addPage([612, 792]);
      y = 748;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(28);
    y -= 8;
    page.drawText(title.toUpperCase(), {
      x: left,
      y,
      size: 10.5,
      font: fontBold,
      color: accentColor,
    });
    y -= 4;
    page.drawLine({
      start: { x: left, y },
      end: { x: 564, y },
      thickness: 0.75,
      color: rgb(0.82, 0.85, 0.9),
    });
    y -= 14;
  };

  // Header
  page.drawText(content.fullName, {
    x: left,
    y,
    size: 18,
    font: fontBold,
    color: accentColor,
  });
  y -= 18;

  const contactLine = [content.email, content.phone, content.location, ...content.links]
    .filter(Boolean)
    .join("  |  ");
  for (const line of wrapText(contactLine, 88)) {
    page.drawText(line, {
      x: left,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.3, 0.35, 0.42),
    });
    y -= 13;
  }

  // Summary
  if (content.summary) {
    drawSectionHeading("Professional Summary");
    for (const line of wrapText(content.summary, 90)) {
      ensureSpace(lineHeight);
      page.drawText(line, { x: left, y, size: 10, font: fontRegular, color: rgb(0.1, 0.12, 0.18) });
      y -= lineHeight;
    }
  }

  // Skills
  if (content.skills.length > 0) {
    drawSectionHeading("Skills");
    for (const line of wrapText(content.skills.join(" • "), 90)) {
      ensureSpace(lineHeight);
      page.drawText(line, { x: left, y, size: 10, font: fontRegular, color: rgb(0.1, 0.12, 0.18) });
      y -= lineHeight;
    }
  }

  const orderedSections =
    templateId === "graduate-fresher"
      ? (["educations", "projects", "experiences"] as const)
      : (["experiences", "projects", "educations"] as const);

  for (const section of orderedSections) {
    if (section === "experiences" && content.experiences.length > 0) {
      drawSectionHeading("Experience");
      for (const exp of content.experiences) {
        ensureSpace(32);
        const header = `${exp.title} — ${exp.company}`;
        const dates = [exp.startDate, exp.endDate ?? "Present"].filter(Boolean).join(" - ");
        page.drawText(header, { x: left, y, size: 10.5, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
        if (dates) {
          page.drawText(dates, { x: 430, y, size: 9.5, font: fontRegular, color: rgb(0.35, 0.4, 0.48) });
        }
        y -= 14;
        for (const h of exp.highlights) {
          for (const [idx, line] of wrapText(h, 86).entries()) {
            ensureSpace(lineHeight);
            page.drawText(idx === 0 ? `• ${line}` : `  ${line}`, {
              x: left + 6,
              y,
              size: 9.8,
              font: fontRegular,
              color: rgb(0.15, 0.18, 0.25),
            });
            y -= lineHeight;
          }
        }
        y -= 4;
      }
    }

    if (section === "projects" && content.projects.length > 0) {
      drawSectionHeading("Projects");
      for (const proj of content.projects) {
        ensureSpace(28);
        const title =
          proj.technologies.length > 0
            ? `${proj.name} (${proj.technologies.slice(0, 5).join(", ")})`
            : proj.name;
        page.drawText(title, { x: left, y, size: 10.5, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
        y -= 14;
        for (const h of proj.highlights) {
          for (const [idx, line] of wrapText(h, 86).entries()) {
            ensureSpace(lineHeight);
            page.drawText(idx === 0 ? `• ${line}` : `  ${line}`, {
              x: left + 6,
              y,
              size: 9.8,
              font: fontRegular,
              color: rgb(0.15, 0.18, 0.25),
            });
            y -= lineHeight;
          }
        }
        y -= 4;
      }
    }

    if (section === "educations" && content.educations.length > 0) {
      drawSectionHeading("Education");
      for (const edu of content.educations) {
        ensureSpace(24);
        const line = `${edu.degree}${edu.fieldOfStudy ? ` in ${edu.fieldOfStudy}` : ""} — ${edu.institution}`;
        page.drawText(line, { x: left, y, size: 10, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
        if (edu.endDate) {
          page.drawText(edu.endDate, { x: 470, y, size: 9.5, font: fontRegular, color: rgb(0.35, 0.4, 0.48) });
        }
        y -= 14;
        if (edu.gpa) {
          page.drawText(`GPA: ${edu.gpa}`, { x: left + 6, y, size: 9.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) });
          y -= 13;
        }
      }
    }
  }

  if (content.certifications.length > 0) {
    drawSectionHeading("Certifications");
    for (const cert of content.certifications) {
      ensureSpace(lineHeight);
      page.drawText(`• ${cert}`, { x: left + 6, y, size: 9.8, font: fontRegular, color: rgb(0.15, 0.18, 0.25) });
      y -= lineHeight;
    }
  }

  return pdfDoc.save();
}

export async function exportResumeToDocx(content: TailoredResumeContent): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      text: content.fullName,
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: [content.email, content.phone, content.location, ...content.links]
            .filter(Boolean)
            .join(" | "),
          size: 20,
        }),
      ],
    }),
  ];

  if (content.summary) {
    children.push(
      new Paragraph({ text: "Professional Summary", heading: HeadingLevel.HEADING_2 }),
      new Paragraph({ text: content.summary })
    );
  }

  if (content.skills.length > 0) {
    children.push(
      new Paragraph({ text: "Skills", heading: HeadingLevel.HEADING_2 }),
      new Paragraph({ text: content.skills.join(", ") })
    );
  }

  if (content.experiences.length > 0) {
    children.push(new Paragraph({ text: "Experience", heading: HeadingLevel.HEADING_2 }));
    for (const exp of content.experiences) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${exp.title} — ${exp.company}`, bold: true }),
            new TextRun({
              text: ` (${[exp.startDate, exp.endDate ?? "Present"].filter(Boolean).join(" - ")})`,
            }),
          ],
        })
      );
      for (const h of exp.highlights) {
        children.push(new Paragraph({ text: h, bullet: { level: 0 } }));
      }
    }
  }

  if (content.projects.length > 0) {
    children.push(new Paragraph({ text: "Projects", heading: HeadingLevel.HEADING_2 }));
    for (const proj of content.projects) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: proj.name, bold: true }),
            ...(proj.technologies.length > 0
              ? [new TextRun({ text: ` (${proj.technologies.join(", ")})` })]
              : []),
          ],
        })
      );
      for (const h of proj.highlights) {
        children.push(new Paragraph({ text: h, bullet: { level: 0 } }));
      }
    }
  }

  if (content.educations.length > 0) {
    children.push(new Paragraph({ text: "Education", heading: HeadingLevel.HEADING_2 }));
    for (const edu of content.educations) {
      children.push(
        new Paragraph({
          text: `${edu.degree}${edu.fieldOfStudy ? ` in ${edu.fieldOfStudy}` : ""} — ${edu.institution}${
            edu.endDate ? ` (${edu.endDate})` : ""
          }`,
        })
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
