import type { WorkbenchPageLocationBrowser } from "@/workbench/public/index";

interface DashboardPageLocationWindow {
  location: { pathname: string; search: string };
  history: {
    readonly state: unknown;
    readonly length: number;
    pushState(state: unknown, unused: string, url: string): void;
    replaceState(state: unknown, unused: string, url: string): void;
    back(): void;
    forward(): void;
    go(delta: number): void;
  };
  addEventListener(type: "popstate", listener: () => void): void;
  removeEventListener(type: "popstate", listener: () => void): void;
}

export const createDashboardPageLocationBrowser = (
  browserWindow: DashboardPageLocationWindow,
): WorkbenchPageLocationBrowser => {
  const current = () => ({
    url: `${browserWindow.location.pathname}${browserWindow.location.search}`,
    state: browserWindow.history.state,
  });

  return {
    current,
    push: (entry) => browserWindow.history.pushState(entry.state, "", entry.url),
    replace: (entry) => browserWindow.history.replaceState(entry.state, "", entry.url),
    back: () => browserWindow.history.back(),
    forward: () => browserWindow.history.forward(),
    go: (delta) => {
      // Browsers drop the oldest entries of a long history.
      if (Math.abs(delta) >= browserWindow.history.length) return false;
      browserWindow.history.go(delta);
      return true;
    },
    onPopState: (listener) => {
      const handlePopState = () => listener(current());
      browserWindow.addEventListener("popstate", handlePopState);
      return {
        dispose: () => browserWindow.removeEventListener("popstate", handlePopState),
      };
    },
  };
};

/** Reads the project ID from a dashboard page URL such as `/projects/<id>/sessions`. */
export const readPageUrlProjectId = (url: string) => {
  const [scope, projectId] = new URL(url, "http://dashboard.local").pathname.split("/").filter(Boolean);
  if (scope !== "projects" || !projectId) return undefined;
  try {
    return decodeURIComponent(projectId);
  } catch {
    return undefined;
  }
};
