// Helm serves this file as a browser script without a build step. Keep the syntax browser-compatible.
// The requested page (including query and fragment) stays in this tab on the preview origin.
async function resumePreview() {
  const page = "pstdio.preview.page";
  const check = await fetch("/.pc/check", { cache: "no-store", redirect: "error" });
  if (location.pathname !== "/.pc/return") {
    // Another tab can finish signing in between the refusal and the check.
    // Retry once, even if a valid cookie still cannot open the document.
    const retry = "pstdio.preview.retry";
    if (check.status === 204) {
      if (Date.now() - Number(sessionStorage.getItem(retry)) < 10000) return;
      sessionStorage.setItem(retry, String(Date.now()));
      location.reload();
      return;
    }
    if (check.status !== 401) return;
    sessionStorage.removeItem(retry);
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
  if (check.status !== 204) return;
  sessionStorage.removeItem(page);
  location.replace(target.href);
}

resumePreview().catch(() => {
  // Leave the recovery instructions visible if the browser blocks storage or the session check.
});
