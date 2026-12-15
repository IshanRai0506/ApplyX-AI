export type SupportedExtensionPortal = "GREENHOUSE" | "LEVER" | "ASHBY" | "WORKABLE" | "UNSUPPORTED";

export interface ExtensionApplicationPack {
  applicationId: string;
  jobTitle: string;
  company: string;
  candidate: {
    fullName: string;
    email: string;
    phone?: string;
    location?: string;
    linkedinUrl?: string;
    githubUrl?: string;
    portfolioUrl?: string;
  };
  coverLetter?: string;
  answers: Array<{ question: string; answer: string }>;
}

export interface FormFieldDescriptor {
  key: string;
  name?: string;
  id?: string;
  label?: string;
  placeholder?: string;
  type: string;
  required?: boolean;
  options?: string[];
  alreadyFilled?: boolean;
}

export interface FieldMappingResult {
  portal: SupportedExtensionPortal;
  mappings: Array<{ fieldKey: string; value: string; matchedBy: string }>;
  missingRequired: FormFieldDescriptor[];
  ambiguousFields: FormFieldDescriptor[];
  unsupportedFields: FormFieldDescriptor[];
  skippedSensitive: FormFieldDescriptor[];
}

export const PORTAL_ADAPTERS: Record<
  Exclude<SupportedExtensionPortal, "UNSUPPORTED">,
  Record<string, string[]>
> = {
  GREENHOUSE: {
    firstName: ["job_application_first_name", "first_name"],
    lastName: ["job_application_last_name", "last_name"],
    email: ["job_application_email", "email"],
    phone: ["job_application_phone", "phone"],
    location: ["job_application_location", "location"],
    linkedinUrl: ["linkedin"],
    githubUrl: ["github"],
    portfolioUrl: ["website", "portfolio"],
    coverLetter: ["cover_letter_text", "cover_letter"],
  },
  LEVER: {
    fullName: ["name"],
    email: ["email"],
    phone: ["phone"],
    location: ["location"],
    linkedinUrl: ["urls[linkedin]", "linkedin"],
    githubUrl: ["urls[github]", "github"],
    portfolioUrl: ["urls[portfolio]", "urls[other]", "portfolio"],
    coverLetter: ["comments", "cover_letter"],
  },
  ASHBY: {
    fullName: ["_systemfield_name", "name"],
    email: ["_systemfield_email", "email"],
    phone: ["_systemfield_phone", "phone"],
    location: ["_systemfield_location", "location"],
    linkedinUrl: ["linkedin"],
    githubUrl: ["github"],
    portfolioUrl: ["website", "portfolio"],
    coverLetter: ["cover_letter"],
  },
  WORKABLE: {
    firstName: ["firstname", "first_name"],
    lastName: ["lastname", "last_name"],
    email: ["email"],
    phone: ["phone"],
    location: ["address", "location"],
    linkedinUrl: ["linkedin"],
    githubUrl: ["github"],
    portfolioUrl: ["website", "portfolio"],
    coverLetter: ["cover_letter", "summary"],
  },
};

export function detectExtensionPortal(url: string): SupportedExtensionPortal {
  const lower = url.toLowerCase();
  if (lower.includes("boards.greenhouse.io")) return "GREENHOUSE";
  if (lower.includes("jobs.lever.co")) return "LEVER";
  if (lower.includes("jobs.ashbyhq.com")) return "ASHBY";
  if (lower.includes("apply.workable.com")) return "WORKABLE";
  return "UNSUPPORTED";
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return {
    firstName: parts[0]!,
    lastName: parts.slice(1).join(" "),
  };
}

export function mapPackToFormFields(
  url: string,
  fields: FormFieldDescriptor[],
  pack: ExtensionApplicationPack
): FieldMappingResult {
  const portal = detectExtensionPortal(url);
  const { firstName, lastName } = splitName(pack.candidate.fullName);

  const mappings: Array<{ fieldKey: string; value: string; matchedBy: string }> = [];
  const missingRequired: FormFieldDescriptor[] = [];
  const ambiguousFields: FormFieldDescriptor[] = [];
  const unsupportedFields: FormFieldDescriptor[] = [];
  const skippedSensitive: FormFieldDescriptor[] = [];

  for (const field of fields) {
    const typeLower = field.type.toLowerCase();
    const descriptor = `${field.name ?? ""} ${field.id ?? ""} ${field.label ?? ""} ${field.placeholder ?? ""}`.toLowerCase();

    // Never touch passwords, hidden tokens, or CAPTCHA inputs
    if (
      typeLower === "password" ||
      typeLower === "hidden" ||
      descriptor.includes("captcha") ||
      descriptor.includes("recaptcha") ||
      descriptor.includes("turnstile") ||
      descriptor.includes("password")
    ) {
      skippedSensitive.push(field);
      continue;
    }

    // Prevent duplicate filling on fields already populated by the user or extension
    if (field.alreadyFilled) {
      continue;
    }

    // Unsupported portal: do not guess field mappings
    if (portal === "UNSUPPORTED") {
      unsupportedFields.push(field);
      continue;
    }

    // File inputs cannot be silently populated via value assignment in browser scripts
    if (typeLower === "file") {
      if (field.required) missingRequired.push(field);
      continue;
    }

    let matchedValue: string | undefined;
    let matchedBy = "";

    {
      const adapter = PORTAL_ADAPTERS[portal];
      const fieldTokens = `${field.name ?? ""} ${field.id ?? ""}`.toLowerCase();
      const candidateMap: Record<string, string | undefined> = {
        firstName,
        lastName,
        fullName: pack.candidate.fullName,
        email: pack.candidate.email,
        phone: pack.candidate.phone,
        location: pack.candidate.location,
        linkedinUrl: pack.candidate.linkedinUrl,
        githubUrl: pack.candidate.githubUrl,
        portfolioUrl: pack.candidate.portfolioUrl,
        coverLetter: pack.coverLetter,
      };
      for (const [key, hints] of Object.entries(adapter)) {
        if (hints.some((hint) => fieldTokens.includes(hint))) {
          matchedValue = candidateMap[key];
          matchedBy = key;
          break;
        }
      }
    }

    if (matchedValue !== undefined) {
      // Matched via portal-specific adapter
    } else if (/\bfirst.?name\b/.test(descriptor)) {
      matchedValue = firstName;
      matchedBy = "firstName";
    } else if (/\blast.?name\b/.test(descriptor)) {
      matchedValue = lastName;
      matchedBy = "lastName";
    } else if (/\bfull.?name\b|\byour name\b|^name$/.test(descriptor.trim())) {
      matchedValue = pack.candidate.fullName;
      matchedBy = "fullName";
    } else if (/\be-?mail\b/.test(descriptor) || typeLower === "email") {
      matchedValue = pack.candidate.email;
      matchedBy = "email";
    } else if (/\bphone\b|\bmobile\b|\btel\b/.test(descriptor) || typeLower === "tel") {
      matchedValue = pack.candidate.phone;
      matchedBy = "phone";
    } else if (/\blinkedin\b/.test(descriptor)) {
      matchedValue = pack.candidate.linkedinUrl;
      matchedBy = "linkedinUrl";
    } else if (/\bgithub\b/.test(descriptor)) {
      matchedValue = pack.candidate.githubUrl;
      matchedBy = "githubUrl";
    } else if (/\bportfolio\b|\bwebsite\b|\bpersonal site\b/.test(descriptor)) {
      matchedValue = pack.candidate.portfolioUrl;
      matchedBy = "portfolioUrl";
    } else if (/\blocation\b|\bcity\b/.test(descriptor)) {
      matchedValue = pack.candidate.location;
      matchedBy = "location";
    } else if (/\bcover.?letter\b/.test(descriptor)) {
      matchedValue = pack.coverLetter;
      matchedBy = "coverLetter";
    } else if (field.label) {
      const labelLower = field.label.toLowerCase();
      const matchedAnswer = pack.answers.find((a) => {
        const qWords = a.question.toLowerCase().split(/\s+/).filter((w) => w.length > 4);
        return qWords.some((w) => labelLower.includes(w));
      });
      if (matchedAnswer) {
        matchedValue = matchedAnswer.answer;
        matchedBy = "preparedAnswer";
      }
    }

    if (matchedValue && matchedValue.trim()) {
      if (typeLower === "select-one" && Array.isArray(field.options) && field.options.length > 0) {
        const lowerVal = matchedValue.trim().toLowerCase();
        const exactOption = field.options.find(
          (opt) => opt.trim().toLowerCase() === lowerVal || opt.toLowerCase().includes(lowerVal)
        );
        if (exactOption) {
          mappings.push({ fieldKey: field.key, value: exactOption, matchedBy });
        } else {
          ambiguousFields.push(field);
        }
      } else {
        mappings.push({ fieldKey: field.key, value: matchedValue, matchedBy });
      }
    } else if (field.required) {
      missingRequired.push(field);
    } else if (typeLower === "textarea" || typeLower === "select-one" || typeLower === "radio" || typeLower === "checkbox") {
      ambiguousFields.push(field);
    }
  }

  return {
    portal,
    mappings,
    missingRequired,
    ambiguousFields,
    unsupportedFields,
    skippedSensitive,
  };
}
