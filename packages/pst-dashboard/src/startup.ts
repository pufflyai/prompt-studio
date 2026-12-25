import { PstdioApiError } from "@pstdio/sdk/client";
import { getApiClient } from "@/lib/api";
import { storeBrowserSession, takeBrowserLoginCode, waitForBrowserLoginLink } from "@/lib/browser-session";
import { startBrowserSession } from "@/lib/startup-session";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { createPreviewFetch } from "./preview-fetch";

if (document.querySelector('meta[name="pstdio-preview-assets"]')) {
  window.fetch = createPreviewFetch(window.fetch.bind(window)) as typeof window.fetch;
}

const authenticate = async () => {
  const initialLink = takeBrowserLoginCode(window.location.hash);
  const url = new URL(window.location.href);
  const preparingDesktop = Boolean(window.promptStudioDesktop) && url.searchParams.has("desktop-startup");
  if (preparingDesktop) {
    url.searchParams.delete("desktop-startup");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }
  const login = preparingDesktop && !initialLink.code ? await waitForBrowserLoginLink() : initialLink;
  // After the initial native link arrives, later links restart an already loading or mounted dashboard.
  window.addEventListener("hashchange", () => {
    if (takeBrowserLoginCode(window.location.hash).code) window.location.reload();
  });
  // Strip one-use secrets before any request or workbench navigation (ADR 0057).
  if (login.code) {
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${login.hash}`);
  }
  return startBrowserSession(login.code, {
    claim: async (code) => (await getApiClient().runtime.claimBrowserSession(code)).secret,
    store: storeBrowserSession,
    checkExisting: async () => {
      try {
        await getApiClient().runtime.ready();
        return true;
      } catch (error) {
        // A server without auth has no runtime routes and answers 404.
        return !(error instanceof PstdioApiError && error.status === 401);
      }
    },
  });
};

// Let the native window deliver its login fragment while the browser loads
// the workbench. Never connect sync or restore a project before authentication.
const session = authenticate();
void session.catch(() => {});
void import("./main")
  .then(({ renderDashboard }) => renderDashboard(session))
  .catch((error) => reportWorkbenchError(error));
