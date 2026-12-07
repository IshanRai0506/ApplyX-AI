// ApplyX AI Assisted Form Filler Content Script (Human-in-the-Loop)
// Never auto-submits forms, never bypasses CAPTCHA/auth, never stores passwords.

function getFieldLabel(el) {
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl) return lbl.textContent.trim();
  }
  const parentLabel = el.closest("label");
  return parentLabel ? parentLabel.textContent.trim() : "";
}

function collectFields() {
  const elements = Array.from(document.querySelectorAll("input, textarea, select"));
  return elements.map((el, idx) => {
    const key = el.id || el.name || `applyx-field-${idx}`;
    el.dataset.applyxKey = key;
    return {
      key,
      el,
      name: el.name || "",
      id: el.id || "",
      label: getFieldLabel(el),
      placeholder: el.placeholder || "",
      type: el.tagName === "SELECT" ? "select-one" : el.tagName === "TEXTAREA" ? "textarea" : el.type || "text",
      required: el.required || el.getAttribute("aria-required") === "true",
    };
  });
}

function showReviewBanner(filledCount, missingCount) {
  const existing = document.getElementById("applyx-review-banner");
  if (existing) existing.remove();

  const banner = document.createElement("div");
  banner.id = "applyx-review-banner";
  banner.style.cssText =
    "position:fixed;bottom:16px;right:16px;z-index:999999;max-width:340px;padding:14px 16px;border-radius:12px;background:#1e1b4b;color:#fff;font-family:system-ui,sans-serif;font-size:13px;box-shadow:0 10px 25px rgba(0,0,0,0.25);";
  banner.innerHTML = `
    <div style="font-weight:700;margin-bottom:4px;">ApplyX AI Assisted Fill</div>
    <div>Filled <strong>${filledCount}</strong> field(s). <strong>${missingCount}</strong> required field(s) need your review/upload.</div>
    <div style="margin-top:6px;font-size:11px;color:#c7d2fe;">Please review all entries carefully and click Submit yourself.</div>
  `;
  document.body.appendChild(banner);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "APPLYX_FILL_FORM" || !msg.pack) return;
  const fields = collectFields();
  const pack = msg.pack;
  const fullName = (pack.candidate?.fullName || "").trim();
  const parts = fullName.split(/\s+/).filter(Boolean);
  const firstName = parts[0] || "";
  const lastName = parts.slice(1).join(" ");

  let filledCount = 0;
  let missingCount = 0;

  for (const f of fields) {
    const t = f.type.toLowerCase();
    const desc = `${f.name} ${f.id} ${f.label} ${f.placeholder}`.toLowerCase();
    if (t === "password" || t === "hidden" || desc.includes("captcha") || desc.includes("turnstile")) continue;
    if (t === "file") {
      if (f.required) missingCount++;
      f.el.style.outline = "2px dashed #f59e0b";
      continue;
    }

    let val = "";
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

    if (val) {
      f.el.value = val;
      f.el.dispatchEvent(new Event("input", { bubbles: true }));
      f.el.dispatchEvent(new Event("change", { bubbles: true }));
      filledCount++;
    } else if (f.required) {
      missingCount++;
      f.el.style.outline = "2px solid #f59e0b";
    }
  }

  showReviewBanner(filledCount, missingCount);
  sendResponse({ ok: true, filledCount, missingCount });
});
