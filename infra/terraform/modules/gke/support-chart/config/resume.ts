// Helm serves this file as a browser script without a build step. Keep the syntax browser-compatible.
// The requested page (including query and fragment) stays in this tab on the preview origin.
async function resumePreview() {
  const page = "pstdio.preview.page";
  const returned = "pstdio.preview.returned";
  if (location.pathname !== "/.pc/return") {
    // Stop if the controller denied the navigation immediately after a successful exchange.
    if (Date.now() - Number(sessionStorage.getItem(returned)) < 10000) return;
    sessionStorage.setItem(page, location.href);
    const entry = document.body.dataset.entry;
    if (entry) location.replace(entry + location.hostname.split(".")[0]);
    return;
  }

  const saved = sessionStorage.getItem(page);
  sessionStorage.removeItem(page);
  const target = new URL(saved || "/", location.origin);
  if (
    target.protocol !== location.protocol ||
    target.origin !== location.origin ||
    target.username ||
    target.password ||
    target.pathname.startsWith("/.pc/")
  )
    return;
  const check = await fetch("/.pc/check", { cache: "no-store", redirect: "error" });
  if (check.status !== 204) return;
  sessionStorage.setItem(returned, String(Date.now()));
  location.replace(target.href);
}

resumePreview().catch(() => {
  // Leave the recovery instructions visible if the browser blocks storage or the session check.
});
