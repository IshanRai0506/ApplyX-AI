// ApplyX AI Assisted Form Filler Content Script (Human-in-the-Loop)
// Never auto-submits forms, never bypasses CAPTCHA/auth, never stores passwords.

const PORTAL_ADAPTERS = {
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

function detectPortal(url) {
  const lower = (url || "").toLowerCase();
  if (lower.includes("boards.greenhouse.io") || lower.includes("job-boards.greenhouse.io")) {
    return "GREENHOUSE";
  }
  if (lower.includes("jobs.lever.co")) return "LEVER";
  if (lower.includes("jobs.ashbyhq.com")) return "ASHBY";
  if (lower.includes("apply.workable.com")) return "WORKABLE";
  return "UNSUPPORTED";
}

function getFieldLabel(el) {
  if (el.id) {
    try {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) return lbl.textContent.trim().replace(/\s+/g, " ");
    } catch {
      // ignore selector escape errors
    }
  }
  const parentLabel = el.closest("label");
  if (parentLabel) return parentLabel.textContent.trim().replace(/\s+/g, " ");
  return (el.getAttribute("aria-label") || el.placeholder || "").trim();
}

function cleanLabel(label, fallback) {
  const raw = (label || fallback || "Untitled field").replace(/\s+/g, " ").replace(/\*+$/, "").trim();
  return raw.length > 64 ? `${raw.slice(0, 61)}...` : raw;
}

function collectFields() {
  const elements = Array.from(document.querySelectorAll("input, textarea, select"));
  return elements.map((el, idx) => {
    const key = el.id || el.name || `applyx-field-${idx}`;
    el.dataset.applyxKey = key;
    const tag = el.tagName;
    const type =
      tag === "SELECT"
        ? "select-one"
        : tag === "TEXTAREA"
        ? "textarea"
        : (el.type || "text").toLowerCase();
    return {
      key,
      el,
      name: el.name || "",
      id: el.id || "",
      label: getFieldLabel(el),
      placeholder: el.placeholder || "",
      type,
      required: el.required || el.getAttribute("aria-required") === "true",
      alreadyFilled:
        type !== "checkbox" &&
        type !== "radio" &&
        type !== "file" &&
        type !== "hidden" &&
        Boolean(el.value?.trim()),
    };
  });
}

function detectPageContext() {
  const h1 = document.querySelector("h1")?.textContent?.trim().replace(/\s+/g, " ") || document.title || "";
  const portal = detectPortal(window.location.href);
  let hostname = "";
  try {
    hostname = new URL(window.location.href).hostname;
  } catch {
    hostname = "";
  }
  return {
    portal,
    hostname,
    url: window.location.href,
    jobTitle: h1.slice(0, 120),
    fieldCount: document.querySelectorAll("input, textarea, select").length,
  };
}

/**
 * Isolated Shadow DOM floating review notification.
 * Prevents ATS page stylesheets from breaking spacing, overlapping text, or hiding controls.
 */
function showReviewBanner({
  portal,
  filledCount,
  skippedFilledCount,
  missingCount,
  uncertainCount,
  resumeRequired,
}) {
  const hostId = "applyx-review-banner-host";
  const existing = document.getElementById(hostId);
  if (existing) existing.remove();

  const host = document.createElement("div");
  host.id = hostId;
  host.style.cssText =
    "position:fixed;bottom:20px;right:20px;z-index:2147483646;max-width:348px;width:calc(100vw - 32px);pointer-events:none;";

  const shadow = host.attachShadow({ mode: "open" });

  const newlyFilled = Number(filledCount) || 0;
  const alreadyFilled = Number(skippedFilledCount) || 0;
  const missingRequired = Number(missingCount) || 0;
  const needsReview = Number(uncertainCount) || 0;
  const hasAnyPopulated = newlyFilled > 0 || alreadyFilled > 0;

  const accentColor =
    missingRequired > 0
      ? "#f59e0b"
      : needsReview > 0 || !hasAnyPopulated
      ? "#818cf8"
      : "#10b981";
  const statusLabel = hasAnyPopulated ? "Autofill complete" : "Needs review";

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    .toast {
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 13px 14px;
      border-radius: 12px;
      background: #0f1624;
      color: #f1f5f9;
      border: 1px solid #243044;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42), 0 2px 6px rgba(0, 0, 0, 0.25);
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      font-size: 12.5px;
      line-height: 1.4;
      opacity: 0;
      transform: translateY(8px);
      transition: opacity 180ms ease, transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .toast.visible {
      opacity: 1;
      transform: translateY(0);
    }
    .toast.closing {
      opacity: 0;
      transform: translateY(6px);
    }
    .top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }
    .title-block {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: ${accentColor};
      flex-shrink: 0;
    }
    .title {
      font-size: 13px;
      font-weight: 600;
      color: #f8fafc;
      letter-spacing: -0.01em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .portal {
      display: inline-flex;
      width: fit-content;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.05em;
      color: #a5b4fc;
      background: rgba(99, 102, 241, 0.14);
      border: 1px solid rgba(99, 102, 241, 0.3);
      border-radius: 999px;
      padding: 1px 7px;
      margin-left: 16px;
    }
    .close {
      appearance: none;
      border: 0;
      background: transparent;
      color: #94a3b8;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      padding: 0;
      transition: background-color 140ms ease, color 140ms ease;
    }
    .close:hover { background: #1e293b; color: #f8fafc; }
    .close:focus-visible { outline: 2px solid #6366f1; outline-offset: 1px; }
    .table {
      width: 100%;
      border-collapse: collapse;
      border-radius: 8px;
      overflow: hidden;
      background: #131c2e;
      border: 1px solid #222f46;
    }
    .table th {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #94a3b8;
      padding: 6px 10px;
      border-bottom: 1px solid #222f46;
      text-align: left;
    }
    .table th.num {
      text-align: right;
    }
    .table td {
      font-size: 12px;
      padding: 6px 10px;
      color: #e2e8f0;
      border-bottom: 1px solid rgba(36, 48, 68, 0.65);
    }
    .table tr:last-child td {
      border-bottom: 0;
    }
    .table td.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
    .count {
      display: inline-flex;
      min-width: 24px;
      justify-content: center;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid #2c3a52;
      background: #1a2438;
      color: #cbd5e1;
    }
    .count.ok {
      color: #6ee7b7;
      border-color: rgba(16, 185, 129, 0.35);
      background: rgba(16, 185, 129, 0.12);
    }
    .count.neutral {
      color: #e2e8f0;
      border-color: rgba(148, 163, 184, 0.3);
      background: rgba(148, 163, 184, 0.12);
    }
    .count.warn {
      color: #fcd34d;
      border-color: rgba(245, 158, 11, 0.35);
      background: rgba(245, 158, 11, 0.12);
    }
    .count.review {
      color: #c7d2fe;
      border-color: rgba(99, 102, 241, 0.35);
      background: rgba(99, 102, 241, 0.14);
    }
    .note {
      font-size: 11.5px;
      color: #94a3b8;
      line-height: 1.45;
      margin: 0;
    }
    @media (prefers-reduced-motion: reduce) {
      .toast { transition: none; transform: none; }
    }
  `;

  const card = document.createElement("div");
  card.className = "toast";
  card.setAttribute("role", "status");
  card.setAttribute("aria-live", "polite");

  const top = document.createElement("div");
  top.className = "top";

  const titleBlock = document.createElement("div");
  titleBlock.className = "title-block";

  const titleWrap = document.createElement("div");
  titleWrap.className = "title-wrap";

  const dot = document.createElement("span");
  dot.className = "dot";
  dot.setAttribute("aria-hidden", "true");

  const title = document.createElement("span");
  title.className = "title";
  title.textContent = `ApplyX · ${statusLabel}`;

  const portalTag = document.createElement("span");
  portalTag.className = "portal";
  portalTag.textContent = portal;

  titleWrap.appendChild(dot);
  titleWrap.appendChild(title);
  titleBlock.appendChild(titleWrap);
  titleBlock.appendChild(portalTag);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "close";
  closeBtn.setAttribute("aria-label", "Dismiss ApplyX notification");
  closeBtn.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

  const dismiss = () => {
    card.classList.remove("visible");
    card.classList.add("closing");
    setTimeout(() => host.remove(), 180);
  };
  closeBtn.addEventListener("click", dismiss);
  card.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss();
  });

  top.appendChild(titleBlock);
  top.appendChild(closeBtn);

  const table = document.createElement("table");
  table.className = "table";

  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  const thLabel = document.createElement("th");
  thLabel.scope = "col";
  thLabel.textContent = "Result";
  const thCount = document.createElement("th");
  thCount.scope = "col";
  thCount.className = "num";
  thCount.textContent = "Count";
  headRow.appendChild(thLabel);
  headRow.appendChild(thCount);
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const rows = [
    { label: "Newly filled", value: newlyFilled, tone: newlyFilled > 0 ? "ok" : "" },
    { label: "Already filled", value: alreadyFilled, tone: alreadyFilled > 0 ? "neutral" : "" },
    { label: "Missing required", value: missingRequired, tone: missingRequired > 0 ? "warn" : "" },
    { label: "Needs review", value: needsReview, tone: needsReview > 0 ? "review" : "" },
  ];

  for (const row of rows) {
    const tr = document.createElement("tr");
    const tdLabel = document.createElement("td");
    tdLabel.textContent = row.label;
    const tdCount = document.createElement("td");
    tdCount.className = "num";
    const badge = document.createElement("span");
    badge.className = row.tone ? `count ${row.tone}` : "count";
    badge.textContent = String(row.value);
    tdCount.appendChild(badge);
    tr.appendChild(tdLabel);
    tr.appendChild(tdCount);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  const note = document.createElement("p");
  note.className = "note";
  if (alreadyFilled > 0) {
    note.textContent = resumeRequired
      ? "When fields are already populated, ApplyX leaves them unchanged. Attach your resume manually, review the remaining fields, and submit manually."
      : "When fields are already populated, ApplyX leaves them unchanged. Review the remaining fields and submit manually.";
  } else if (resumeRequired) {
    note.textContent =
      "Attach your resume manually in the highlighted upload field, review all answers, and click Submit yourself.";
  } else {
    note.textContent = "Review every populated field carefully and click Submit yourself when ready.";
  }

  card.appendChild(style);
  card.appendChild(top);
  card.appendChild(table);
  card.appendChild(note);

  shadow.appendChild(card);
  document.body.appendChild(host);

  requestAnimationFrame(() => {
    card.classList.add("visible");
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return;
  }
  if (msg?.type === "APPLYX_INSPECT_PAGE") {
    sendResponse(detectPageContext());
    return;
  }

  if (msg?.type !== "APPLYX_FILL_FORM" || !msg.pack) return;
  const portal = detectPortal(window.location.href);
  if (portal === "UNSUPPORTED") {
    sendResponse({
      portal,
      filledCount: 0,
      skippedFilledCount: 0,
      missingCount: 0,
      uncertainCount: 0,
      fileFieldCount: 0,
      resumeRequired: false,
      unsupported: true,
      error: "This portal is not a supported ATS adapter. Use copy-ready details from ApplyX AI.",
    });
    return;
  }

  const fields = collectFields();
  const pack = msg.pack;
  const fullName = (pack.candidate?.fullName || "").trim();
  const parts = fullName.split(/\s+/).filter(Boolean);
  const firstName = parts[0] || "";
  const lastName = parts.slice(1).join(" ");

  const adapter = PORTAL_ADAPTERS[portal];
  const candidateValues = {
    firstName,
    lastName,
    fullName,
    email: pack.candidate?.email || "",
    phone: pack.candidate?.phone || "",
    location: pack.candidate?.location || "",
    linkedinUrl: pack.candidate?.linkedinUrl || "",
    githubUrl: pack.candidate?.githubUrl || "",
    portfolioUrl: pack.candidate?.portfolioUrl || "",
    coverLetter: pack.coverLetter || "",
  };

  let filledCount = 0;
  let skippedFilledCount = 0;
  let missingCount = 0;
  let uncertainCount = 0;
  let fileFieldCount = 0;
  let resumeRequired = false;

  const filledLabels = [];
  const skippedFilledLabels = [];
  const missingLabels = [];
  const uncertainLabels = [];

  for (const f of fields) {
    const t = f.type.toLowerCase();
    const desc = `${f.name} ${f.id} ${f.label} ${f.placeholder}`.toLowerCase();

    if (
      t === "password" ||
      t === "hidden" ||
      desc.includes("captcha") ||
      desc.includes("recaptcha") ||
      desc.includes("turnstile") ||
      desc.includes("password")
    ) {
      continue;
    }

    if (t === "file") {
      fileFieldCount++;
      if (f.required) {
        resumeRequired = true;
        missingCount++;
        missingLabels.push(cleanLabel(f.label, f.name || "Resume / file upload"));
      }
      f.el.style.outline = "1.5px dashed rgba(245, 158, 11, 0.78)";
      f.el.style.outlineOffset = "2px";
      continue;
    }

    if (f.alreadyFilled) {
      skippedFilledCount++;
      skippedFilledLabels.push(cleanLabel(f.label, f.name || f.key));
      continue;
    }

    let val = "";
    if (adapter) {
      const tokens = `${f.name} ${f.id}`.toLowerCase();
      for (const [key, hints] of Object.entries(adapter)) {
        if (hints.some((hint) => tokens.includes(hint))) {
          val = candidateValues[key] || "";
          break;
        }
      }
    }

    if (!val) {
      if (/\bfirst.?name\b/.test(desc)) val = firstName;
      else if (/\blast.?name\b/.test(desc)) val = lastName;
      else if (/\bfull.?name\b|\byour name\b|^name$/.test(desc.trim())) val = fullName;
      else if (/\be-?mail\b/.test(desc) || t === "email") val = pack.candidate?.email || "";
      else if (/\bphone\b|\bmobile\b|\btel\b/.test(desc) || t === "tel") val = pack.candidate?.phone || "";
      else if (/\blinkedin\b/.test(desc)) val = pack.candidate?.linkedinUrl || "";
      else if (/\bgithub\b/.test(desc)) val = pack.candidate?.githubUrl || "";
      else if (/\bportfolio\b|\bwebsite\b/.test(desc)) val = pack.candidate?.portfolioUrl || "";
      else if (/\blocation\b|\bcity\b/.test(desc)) val = pack.candidate?.location || "";
      else if (/\bcover.?letter\b/.test(desc)) val = pack.coverLetter || "";
      else if (f.label && Array.isArray(pack.answers)) {
        const lblLower = f.label.toLowerCase();
        const matchedAns = pack.answers.find((a) => {
          const words = (a.question || "").toLowerCase().split(/\s+/).filter((w) => w.length > 4);
          return words.some((w) => lblLower.includes(w));
        });
        if (matchedAns) val = matchedAns.answer || "";
      }
    }

    if (val) {
      if (t === "select-one") {
        const options = Array.from(f.el.options || []);
        const lowerVal = val.trim().toLowerCase();
        const match = options.find(
          (o) =>
            o.text.trim().toLowerCase() === lowerVal ||
            o.value.trim().toLowerCase() === lowerVal ||
            o.text.trim().toLowerCase().includes(lowerVal)
        );
        if (match) {
          f.el.value = match.value;
          f.el.dispatchEvent(new Event("change", { bubbles: true }));
          f.el.dataset.applyxFilled = "true";
          filledCount++;
          filledLabels.push(cleanLabel(f.label, f.name || f.key));
        } else {
          uncertainCount++;
          uncertainLabels.push(cleanLabel(f.label, f.name || f.key));
          f.el.style.boxShadow = "0 0 0 2px rgba(99, 102, 241, 0.5)";
        }
      } else {
        f.el.value = val;
        f.el.dispatchEvent(new Event("input", { bubbles: true }));
        f.el.dispatchEvent(new Event("change", { bubbles: true }));
        f.el.dataset.applyxFilled = "true";
        filledCount++;
        filledLabels.push(cleanLabel(f.label, f.name || f.key));
      }
    } else if (f.required) {
      missingCount++;
      missingLabels.push(cleanLabel(f.label, f.name || f.key));
      f.el.style.boxShadow = "0 0 0 2px rgba(245, 158, 11, 0.55)";
    } else if (t === "textarea" || t === "select-one" || t === "checkbox" || t === "radio") {
      uncertainCount++;
      uncertainLabels.push(cleanLabel(f.label, f.name || f.key));
    }
  }

  showReviewBanner({
    portal,
    filledCount,
    skippedFilledCount,
    missingCount,
    uncertainCount,
    resumeRequired,
  });
  sendResponse({
    portal,
    filledCount,
    skippedFilledCount,
    missingCount,
    uncertainCount,
    fileFieldCount,
    resumeRequired,
    filledLabels: filledLabels.slice(0, 20),
    skippedFilledLabels: skippedFilledLabels.slice(0, 20),
    missingLabels: missingLabels.slice(0, 20),
    uncertainLabels: uncertainLabels.slice(0, 20),
  });
});
