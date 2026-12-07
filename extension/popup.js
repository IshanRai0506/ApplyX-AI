document.getElementById("fillBtn").addEventListener("click", async () => {
  const statusEl = document.getElementById("status");
  const raw = document.getElementById("packJson").value.trim();
  if (!raw) {
    statusEl.textContent = "Paste your Application Pack JSON first.";
    return;
  }

  let pack;
  try {
    pack = JSON.parse(raw);
  } catch {
    statusEl.textContent = "Invalid JSON format.";
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    statusEl.textContent = "No active tab found.";
    return;
  }

  chrome.tabs.sendMessage(tab.id, { type: "APPLYX_FILL_FORM", pack }, (res) => {
    if (chrome.runtime.lastError) {
      statusEl.textContent = "Open a supported ATS portal (Greenhouse, Lever, Ashby, Workable) first.";
      return;
    }
    statusEl.textContent = `Filled ${res.filledCount} field(s). ${res.missingCount} required field(s) highlighted for review.`;
  });
});
