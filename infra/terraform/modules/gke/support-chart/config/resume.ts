// Helm serves this file as a browser script without a build step. Keep the syntax browser-compatible.
async function pageId(href = location.href) {
  // Avoid retaining the page's query or fragment after a successful return.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(href));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

// The requested page (including query and fragment) stays in this tab on the preview origin.
async function resumePreview() {
  const page = "pstdio.preview.page";
  const returned = "pstdio.preview.returned";
  if (location.pathname !== "/.pc/return") {
    // Stop if the controller denied the navigation immediately after a successful exchange.
    const [time, id] = (sessionStorage.getItem(returned) || "").split(":");
    sessionStorage.removeItem(returned);
    if (Date.now() - Number(time) < 10000 && id === (await pageId())) return;
    sessionStorage.setItem(page, location.href);
    const entry = document.body.dataset.entry;
    if (entry) location.replace(entry + location.hostname.split(".")[0]);
    return;
  }

  const saved = sessionStorage.getItem(page);
  const target = new URL(saved || "/", location.origin);
  if (
    target.protocol !== location.protocol ||
    target.origin !== location.origin ||
    target.username ||
    target.password ||
    /^\/\.pc\/(?:frames\/|(?:open|embed|embed\.js|check|return|resume\.js)$)/.test(target.pathname)
  )
    return;
  const check = await fetch("/.pc/check", { cache: "no-store", redirect: "error" });
  if (check.status !== 204) return;
  sessionStorage.setItem(returned, `${Date.now()}:${await pageId(target.href)}`);
  sessionStorage.removeItem(page);
  location.replace(target.href);
}

resumePreview().catch(() => {
  // Leave the recovery instructions visible if the browser blocks storage or the session check.
});
