let loadedPacks = [];
let activeOrigin = "https://apply-x-ai.vercel.app";

const portalBadge = document.getElementById("portalBadge");
const connStatus = document.getElementById("connStatus");
const authPrompt = document.getElementById("authPrompt");
const loginLink = document.getElementById("loginLink");
const originSelect = document.getElementById("originSelect");
const packControls = document.getElementById("packControls");
const packSelect = document.getElementById("packSelect");
const resumeSelect = document.getElementById("resumeSelect");
const statusEl = document.getElementById("status");
const fillBtn = document.getElementById("fillBtn");

async function inspectCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    portalBadge.textContent = "No tab";
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: "APPLYX_INSPECT_PAGE" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      portalBadge.textContent = "Unsupported Page";
      portalBadge.className = "badge warn";
      return;
    }
    portalBadge.textContent = res.portal === "UNSUPPORTED" ? "Unsupported ATS" : res.portal;
    portalBadge.className = res.portal === "UNSUPPORTED" ? "badge warn" : "badge";
  });
}

function loadAccountPacks(origin) {
  activeOrigin = origin;
  loginLink.href = `${origin}/login`;
  connStatus.textContent = "Connecting to ApplyX AI...";
  authPrompt.style.display = "none";

  chrome.runtime.sendMessage({ type: "APPLYX_FETCH_PACKS", origin }, (res) => {
    if (!res?.ok) {
      packControls.style.display = "none";
      authPrompt.style.display = "block";
      connStatus.textContent =
        res?.errorCode === "SESSION_EXPIRED"
          ? "Session expired or not signed in."
          : "Unable to reach ApplyX AI.";
      return;
    }

    connStatus.textContent = `Connected: ${res.userEmail}`;
    loadedPacks = res.packs || [];
    packControls.style.display = "block";

    packSelect.innerHTML = "";
    if (loadedPacks.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No prepared packs — prepare one in One-Click Apply";
      packSelect.appendChild(opt);
    } else {
      for (const p of loadedPacks) {
        const opt = document.createElement("option");
        opt.value = p.applicationId;
        opt.textContent = `${p.jobTitle} — ${p.company} (${p.status})`;
        packSelect.appendChild(opt);
      }
    }

    resumeSelect.innerHTML = "";
    const resumes = res.resumes || [];
    if (resumes.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Verified Master Profile";
      resumeSelect.appendChild(opt);
    } else {
      for (const r of resumes) {
        const opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = `${r.title}${r.isMaster ? " (Default)" : ""}`;
        resumeSelect.appendChild(opt);
      }
    }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  const stored = await chrome.storage.local.get(["applyxAppOrigin"]);
  if (stored.applyxAppOrigin) {
    originSelect.value = stored.applyxAppOrigin;
  }
  await inspectCurrentTab();
  loadAccountPacks(originSelect.value);
});

originSelect.addEventListener("change", async () => {
  await chrome.storage.local.set({ applyxAppOrigin: originSelect.value });
  loadAccountPacks(originSelect.value);
});

document.getElementById("retryConnBtn").addEventListener("click", () => {
  loadAccountPacks(originSelect.value);
});

fillBtn.addEventListener("click", async () => {
  const raw = document.getElementById("packJson").value.trim();
  let pack = null;

  if (raw) {
    try {
      pack = JSON.parse(raw);
    } catch {
      statusEl.textContent = "Invalid JSON format.";
      return;
    }
  } else {
    const selectedId = packSelect.value;
    pack = loadedPacks.find((p) => p.applicationId === selectedId) || null;
  }

  if (!pack) {
    statusEl.textContent = "Select a prepared Application Pack or paste Pack JSON first.";
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    statusEl.textContent = "No active tab found.";
    return;
  }

  fillBtn.disabled = true;
  statusEl.textContent = "Filling supported fields...";

  chrome.tabs.sendMessage(tab.id, { type: "APPLYX_FILL_FORM", pack }, (res) => {
    fillBtn.disabled = false;
    if (chrome.runtime.lastError || !res) {
      statusEl.textContent =
        "Open a supported ATS portal (Greenhouse, Lever, Ashby, Workable) first.";
      return;
    }
    if (res.unsupported) {
      statusEl.textContent = res.error;
      return;
    }

    const parts = [
      `Portal: ${res.portal}`,
      `Filled: ${res.filledCount}`,
      `Missing required: ${res.missingCount}`,
      `Needs review: ${res.uncertainCount}`,
    ];
    if (res.missingLabels?.length) {
      parts.push(`Missing: ${res.missingLabels.join(", ")}`);
    }
    statusEl.textContent = parts.join(" • ");

    if (pack.applicationId) {
      chrome.runtime.sendMessage({
        type: "APPLYX_REPORT_AUTOFILL",
        origin: activeOrigin,
        payload: {
          applicationId: pack.applicationId,
          filledCount: res.filledCount,
          missingCount: res.missingCount,
          portal: res.portal,
        },
      });
    }
  });
});
