const APP_ORIGIN = "https://apply-x-ai.vercel.app";

let loadedPacks = [];
let loadedResumes = [];
let detectedPortal = "UNKNOWN";
let isConnected = false;

const portalBadge = document.getElementById("portalBadge");
const siteHost = document.getElementById("siteHost");
const siteTitle = document.getElementById("siteTitle");
const connDot = document.getElementById("connDot");
const connStatus = document.getElementById("connStatus");
const connSub = document.getElementById("connSub");
const authPrompt = document.getElementById("authPrompt");
const loginLink = document.getElementById("loginLink");
const packControls = document.getElementById("packControls");
const packSelect = document.getElementById("packSelect");
const resumeSelect = document.getElementById("resumeSelect");
const resumeChip = document.getElementById("resumeChip");
const resumeChipName = document.getElementById("resumeChipName");
const packJsonInput = document.getElementById("packJson");
const fillBtn = document.getElementById("fillBtn");
const fillBtnText = document.getElementById("fillBtnText");
const refreshBtn = document.getElementById("refreshBtn");
const retryConnBtn = document.getElementById("retryConnBtn");
const alertBox = document.getElementById("alertBox");
const summaryCard = document.getElementById("summaryCard");
const summaryHeadline = document.getElementById("summaryHeadline");
const summaryBadge = document.getElementById("summaryBadge");
const summaryGroups = document.getElementById("summaryGroups");
const summaryNote = document.getElementById("summaryNote");
const resumeReminder = document.getElementById("resumeReminder");

function showAlert(message, variant = "") {
  alertBox.textContent = message;
  alertBox.className = variant ? `alert show ${variant}` : "alert show";
}

function hideAlert() {
  alertBox.className = "alert";
  alertBox.textContent = "";
}

function hideSummary() {
  summaryCard.classList.remove("show");
  summaryGroups.innerHTML = "";
  summaryNote.style.display = "none";
  summaryNote.textContent = "";
  resumeReminder.style.display = "none";
}

function updateResumeChip() {
  const selectedId = resumeSelect.value;
  const found = loadedResumes.find((r) => r.id === selectedId);
  if (found) {
    resumeChipName.textContent = `${found.title}${found.isMaster ? " (Default)" : ""}`;
    resumeChip.style.display = "flex";
  } else if (loadedResumes.length === 0 && isConnected) {
    resumeChipName.textContent = "Verified Master Profile";
    resumeChip.style.display = "flex";
  } else {
    resumeChip.style.display = "none";
  }
}

function updateFillButtonState() {
  const hasManualJson = packJsonInput.value.trim().length > 0;
  const hasSelectedPack = Boolean(packSelect.value);
  const supportedPortal =
    detectedPortal === "GREENHOUSE" ||
    detectedPortal === "LEVER" ||
    detectedPortal === "ASHBY" ||
    detectedPortal === "WORKABLE";

  fillBtn.disabled = !supportedPortal || !(hasManualJson || (isConnected && hasSelectedPack));
}

function setFilling(active) {
  if (active) {
    fillBtn.disabled = true;
    fillBtnText.textContent = "Autofilling...";
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    fillBtn.prepend(spinner);
  } else {
    const oldSpinner = fillBtn.querySelector(".spinner");
    if (oldSpinner) oldSpinner.remove();
    fillBtnText.textContent = "Autofill Application";
    updateFillButtonState();
  }
}

function addSummaryGroup(title, count, labels, badgeVariant, openByDefault = false) {
  const hasLabels = Array.isArray(labels) && labels.length > 0;

  if (!hasLabels) {
    const row = document.createElement("div");
    row.className = "summary-row";

    const labelSpan = document.createElement("span");
    labelSpan.textContent = title;

    const countSpan = document.createElement("span");
    countSpan.className = badgeVariant ? `summary-count ${badgeVariant}` : "summary-count";
    countSpan.textContent = String(count);

    row.appendChild(labelSpan);
    row.appendChild(countSpan);
    summaryGroups.appendChild(row);
    return;
  }

  const details = document.createElement("details");
  details.className = "summary-group";
  if (openByDefault) details.open = true;

  const summary = document.createElement("summary");
  const labelSpan = document.createElement("span");
  labelSpan.textContent = title;

  const countSpan = document.createElement("span");
  countSpan.className = badgeVariant ? `summary-count ${badgeVariant}` : "summary-count";
  countSpan.textContent = String(count);

  summary.appendChild(labelSpan);
  summary.appendChild(countSpan);
  details.appendChild(summary);

  const ul = document.createElement("ul");
  ul.className = "summary-list";
  for (const item of labels) {
    const li = document.createElement("li");
    li.textContent = item;
    ul.appendChild(li);
  }
  details.appendChild(ul);

  summaryGroups.appendChild(details);
}

function renderSummary(res) {
  summaryGroups.innerHTML = "";

  const newlyFilled = Number(res.filledCount) || 0;
  const alreadyFilled = Number(res.skippedFilledCount) || 0;
  const missingRequired = Number(res.missingCount) || 0;
  const needsReview = Number(res.uncertainCount) || 0;
  const hasAnyPopulated = newlyFilled > 0 || alreadyFilled > 0;

  summaryHeadline.textContent = hasAnyPopulated
    ? `${res.portal} · Autofill complete`
    : `${res.portal} · Needs review`;

  if (missingRequired > 0) {
    summaryBadge.textContent = "Missing required";
    summaryBadge.className = "badge warn";
  } else if (needsReview > 0 || !hasAnyPopulated) {
    summaryBadge.textContent = "Needs review";
    summaryBadge.className = "badge review";
  } else {
    summaryBadge.textContent = "Complete";
    summaryBadge.className = "badge ok";
  }

  addSummaryGroup(
    "Newly filled",
    newlyFilled,
    res.filledLabels,
    newlyFilled > 0 ? "ok" : "",
    newlyFilled > 0 && missingRequired === 0
  );
  addSummaryGroup(
    "Already filled",
    alreadyFilled,
    res.skippedFilledLabels,
    alreadyFilled > 0 ? "neutral" : ""
  );
  addSummaryGroup(
    "Missing required",
    missingRequired,
    res.missingLabels,
    missingRequired > 0 ? "warn" : "",
    missingRequired > 0
  );
  addSummaryGroup(
    "Needs review",
    needsReview,
    res.uncertainLabels,
    needsReview > 0 ? "review" : ""
  );

  if (alreadyFilled > 0) {
    summaryNote.textContent =
      "When fields are already populated, ApplyX leaves them unchanged. Review the remaining fields and submit manually.";
    summaryNote.style.display = "block";
  } else {
    summaryNote.style.display = "none";
    summaryNote.textContent = "";
  }

  if (res.resumeRequired || res.fileFieldCount > 0) {
    const selectedResume = loadedResumes.find((r) => r.id === resumeSelect.value);
    const resumeLabel = selectedResume ? selectedResume.title : "your tailored resume";
    resumeReminder.textContent = res.resumeRequired
      ? `Resume upload required: attach ${resumeLabel} manually in the highlighted upload field.`
      : `File upload detected: attach ${resumeLabel} manually if needed.`;
    resumeReminder.style.display = "block";
  } else {
    resumeReminder.style.display = "none";
  }

  summaryCard.classList.add("show");
}

async function inspectCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    detectedPortal = "UNSUPPORTED";
    siteHost.textContent = "No active tab";
    siteTitle.textContent = "Open a supported ATS page";
    portalBadge.textContent = "Unavailable";
    portalBadge.className = "badge warn";
    updateFillButtonState();
    return;
  }

  let hostname = "Current tab";
  try {
    hostname = new URL(tab.url || "").hostname || "Current tab";
  } catch {
    hostname = "Current tab";
  }
  siteHost.textContent = hostname;

  chrome.tabs.sendMessage(tab.id, { type: "APPLYX_INSPECT_PAGE" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      detectedPortal = "UNSUPPORTED";
      siteTitle.textContent = "Not a supported ATS application page";
      portalBadge.textContent = "Unsupported";
      portalBadge.className = "badge warn";
      showAlert(
        "Autofill supports Greenhouse, Lever, Ashby, and Workable. On other sites, use copy-ready details from ApplyX AI.",
        "warn"
      );
      updateFillButtonState();
      return;
    }

    detectedPortal = res.portal || "UNSUPPORTED";
    siteHost.textContent = res.hostname || hostname;
    siteTitle.textContent = res.jobTitle || `${res.fieldCount || 0} form fields detected`;

    if (detectedPortal === "UNSUPPORTED") {
      portalBadge.textContent = "Unsupported";
      portalBadge.className = "badge warn";
      showAlert("This website is not supported for autofill yet.", "warn");
    } else {
      portalBadge.textContent = detectedPortal;
      portalBadge.className = "badge ok";
      hideAlert();
    }
    updateFillButtonState();
  });
}

function loadAccountPacks() {
  loginLink.href = `${APP_ORIGIN}/login`;
  connStatus.textContent = "Connecting to ApplyX AI...";
  connSub.textContent = "Checking authenticated session";
  connDot.className = "dot";
  authPrompt.style.display = "none";
  refreshBtn.disabled = true;

  chrome.runtime.sendMessage({ type: "APPLYX_FETCH_PACKS" }, (res) => {
    refreshBtn.disabled = false;
    if (!res?.ok) {
      isConnected = false;
      packControls.style.display = "none";
      authPrompt.style.display = "block";
      connDot.className = "dot offline";
      if (res?.errorCode === "SESSION_EXPIRED") {
        connStatus.textContent = "Not signed in";
        connSub.textContent = "Sign in to sync your profile and packs";
      } else {
        connStatus.textContent = "Connection unavailable";
        connSub.textContent = "Check your connection and retry";
      }
      updateFillButtonState();
      return;
    }

    isConnected = true;
    connDot.className = "dot online";
    connStatus.textContent = res.userEmail || "Connected";
    loadedPacks = res.packs || [];
    loadedResumes = res.resumes || [];
    connSub.textContent = `${loadedPacks.length} prepared pack${loadedPacks.length === 1 ? "" : "s"} synced`;
    packControls.style.display = "block";

    packSelect.innerHTML = "";
    if (loadedPacks.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No packs yet — create one in One-Click Apply";
      packSelect.appendChild(opt);
    } else {
      for (const p of loadedPacks) {
        const opt = document.createElement("option");
        opt.value = p.applicationId;
        opt.textContent = `${p.jobTitle} — ${p.company}`;
        packSelect.appendChild(opt);
      }
    }

    resumeSelect.innerHTML = "";
    if (loadedResumes.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Verified Master Profile";
      resumeSelect.appendChild(opt);
    } else {
      for (const r of loadedResumes) {
        const opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = `${r.title}${r.isMaster ? " (Default)" : ""}`;
        resumeSelect.appendChild(opt);
      }
    }

    updateResumeChip();
    updateFillButtonState();
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await inspectCurrentTab();
  loadAccountPacks();
});

refreshBtn.addEventListener("click", loadAccountPacks);
retryConnBtn.addEventListener("click", loadAccountPacks);
packSelect.addEventListener("change", updateFillButtonState);
resumeSelect.addEventListener("change", updateResumeChip);
packJsonInput.addEventListener("input", updateFillButtonState);

fillBtn.addEventListener("click", async () => {
  hideAlert();
  hideSummary();

  const raw = packJsonInput.value.trim();
  let pack = null;

  if (raw) {
    try {
      pack = JSON.parse(raw);
    } catch {
      showAlert("Invalid JSON format. Copy the Extension Pack JSON from One-Click Apply.", "error");
      return;
    }
  } else {
    const selectedId = packSelect.value;
    pack = loadedPacks.find((p) => p.applicationId === selectedId) || null;
  }

  if (!pack || typeof pack !== "object" || !pack.candidate) {
    showAlert("Select a prepared Application Pack or paste valid Pack JSON first.", "warn");
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    showAlert("No active browser tab found.", "error");
    return;
  }

  setFilling(true);

  chrome.tabs.sendMessage(tab.id, { type: "APPLYX_FILL_FORM", pack }, (res) => {
    setFilling(false);

    if (chrome.runtime.lastError || !res) {
      showAlert(
        "Could not access this page. Reload the ATS tab and ensure it is Greenhouse, Lever, Ashby, or Workable.",
        "error"
      );
      return;
    }

    if (res.unsupported) {
      showAlert(res.error || "This website is not supported for autofill.", "warn");
      return;
    }

    renderSummary(res);

    if (pack.applicationId) {
      chrome.runtime.sendMessage(
        {
          type: "APPLYX_REPORT_AUTOFILL",
          payload: {
            applicationId: pack.applicationId,
            filledCount: res.filledCount,
            missingCount: res.missingCount,
            portal: res.portal,
          },
        },
        (reportRes) => {
          if (reportRes?.errorCode === "SESSION_EXPIRED") {
            connDot.className = "dot offline";
            connStatus.textContent = "Session expired";
            connSub.textContent = "Sign in again to sync autofill status";
            authPrompt.style.display = "block";
          }
        }
      );
    }
  });
});
