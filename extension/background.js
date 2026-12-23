const APP_ORIGIN = "https://apply-x-ai.vercel.app";

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return;
  }

  if (msg?.type === "APPLYX_FETCH_PACKS") {
    (async () => {
      try {
        const res = await fetch(`${APP_ORIGIN}/api/extension/packs`, {
          method: "GET",
          credentials: "include",
        });
        if (res.status === 401) {
          sendResponse({ ok: false, errorCode: "SESSION_EXPIRED", origin: APP_ORIGIN });
          return;
        }
        if (!res.ok) {
          sendResponse({ ok: false, errorCode: `HTTP_${res.status}`, origin: APP_ORIGIN });
          return;
        }
        const data = await res.json();
        sendResponse({ ok: true, origin: APP_ORIGIN, ...data });
      } catch {
        sendResponse({ ok: false, errorCode: "NETWORK_ERROR", origin: APP_ORIGIN });
      }
    })();
    return true;
  }

  if (msg?.type === "APPLYX_REPORT_AUTOFILL") {
    (async () => {
      try {
        const res = await fetch(`${APP_ORIGIN}/api/extension/packs`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(msg.payload),
        });
        if (res.status === 401) {
          sendResponse({ ok: false, errorCode: "SESSION_EXPIRED" });
          return;
        }
        sendResponse({ ok: res.ok, errorCode: res.ok ? undefined : `HTTP_${res.status}` });
      } catch {
        sendResponse({ ok: false, errorCode: "NETWORK_ERROR" });
      }
    })();
    return true;
  }
});
