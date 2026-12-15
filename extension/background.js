const DEFAULT_APP_ORIGIN = "https://apply-x-ai.vercel.app";
const ALLOWED_ORIGINS = new Set([
  "https://apply-x-ai.vercel.app",
  "http://localhost:3000",
]);

function resolveAllowedOrigin(candidate) {
  if (typeof candidate === "string" && ALLOWED_ORIGINS.has(candidate)) {
    return candidate;
  }
  return null;
}

async function getAppOrigin() {
  const stored = await chrome.storage.local.get(["applyxAppOrigin"]);
  return resolveAllowedOrigin(stored.applyxAppOrigin) || DEFAULT_APP_ORIGIN;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return;
  }

  if (msg?.type === "APPLYX_FETCH_PACKS") {
    (async () => {
      try {
        const origin = resolveAllowedOrigin(msg.origin) || (await getAppOrigin());
        const res = await fetch(`${origin}/api/extension/packs`, {
          method: "GET",
          credentials: "include",
        });
        if (res.status === 401) {
          sendResponse({ ok: false, errorCode: "SESSION_EXPIRED", origin });
          return;
        }
        if (!res.ok) {
          sendResponse({ ok: false, errorCode: `HTTP_${res.status}`, origin });
          return;
        }
        const data = await res.json();
        sendResponse({ ok: true, origin, ...data });
      } catch {
        sendResponse({ ok: false, errorCode: "NETWORK_ERROR" });
      }
    })();
    return true;
  }

  if (msg?.type === "APPLYX_REPORT_AUTOFILL") {
    (async () => {
      try {
        const origin = resolveAllowedOrigin(msg.origin) || (await getAppOrigin());
        const res = await fetch(`${origin}/api/extension/packs`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(msg.payload),
        });
        sendResponse({ ok: res.ok });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }
});
