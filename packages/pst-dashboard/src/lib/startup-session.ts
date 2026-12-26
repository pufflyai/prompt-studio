import { reportClientError } from "./client-errors";
import { readDesktopProjectTabs } from "./desktop-project-tabs-bridge";
import { createDesktopWorkbenchStorage, type DesktopWorkbenchStorageBridge } from "./desktop-workbench-storage";
import { connectDashboardSync } from "./sync/dashboard-sync";

interface SessionActions {
  claim(code: string): Promise<string>;
  store(secret: string): void;
  checkExisting(): Promise<boolean>;
}

export const startBrowserSession = async (code: string | null, actions: SessionActions, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  if (code) {
    try {
      // Successful redemption already required a ready runtime. The server
      // authenticates the resulting session on every subsequent request.
      const secret = await actions.claim(code);
      signal?.throwIfAborted();
      if (secret) {
        actions.store(secret);
        return true;
      }
    } catch {
      // Expired links and blocked storage may still have a valid older session.
    }
  }
  signal?.throwIfAborted();
  return actions.checkExisting();
};

export interface DashboardSession {
  sync: ReturnType<typeof connectDashboardSync>;
  sharedStorage: Awaited<ReturnType<typeof createDesktopWorkbenchStorage>>;
  projectTabs: Awaited<ReturnType<typeof readDesktopProjectTabs>>;
}

// The page owns its stream from the first authenticated read through the last
// workbench unmount. Loading a module never transfers or recreates ownership.
export const startDashboardPage = async (
  target: EventTarget & { promptStudioDesktop?: DesktopWorkbenchStorageBridge },
  authenticate: (signal: AbortSignal) => Promise<boolean>,
  load: () => Promise<{ renderDashboard(session: DashboardSession | undefined, signal: AbortSignal): Promise<void> }>,
  connect = connectDashboardSync,
) => {
  const page = new AbortController();
  const { signal } = page;
  let sync: DashboardSession["sync"] | undefined;
  const close = () => {
    if (signal.aborted) return;
    page.abort();
    void sync?.dispose().catch(reportClientError);
  };
  target.addEventListener(
    "pagehide",
    (event) => {
      if (!(event as PageTransitionEvent).persisted) close();
    },
    { signal },
  );

  const prepare = async () => {
    const authorized = await authenticate(signal);
    signal.throwIfAborted();
    if (!authorized) return;
    sync = connect();
    const [projectTabs, sharedStorage] = await Promise.all([
      readDesktopProjectTabs(target.promptStudioDesktop),
      createDesktopWorkbenchStorage(target.promptStudioDesktop, signal),
    ]);
    return { sync, projectTabs, sharedStorage };
  };
  try {
    const [session, ui] = await Promise.all([prepare(), load()]);
    if (!signal.aborted) await ui.renderDashboard(session, signal);
  } catch (error) {
    if (signal.aborted) return;
    close();
    throw error;
  }
};
