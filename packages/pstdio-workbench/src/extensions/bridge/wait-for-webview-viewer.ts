import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../core";

export const waitForWebviewViewer = (
  workbench: WorkbenchCore,
  identity: PlacementIdentity,
  isRetained: () => boolean,
  signal: AbortSignal,
) =>
  new Promise<void>((resolve, reject) => {
    const cleanups: (() => void)[] = [];
    const finish = (error?: unknown) => {
      for (const cleanup of cleanups) cleanup();
      if (error !== undefined) reject(error);
      else resolve();
    };
    const abort = () => finish(signal.reason);
    const check = () => {
      if (!isRetained()) finish(new Error("The calling viewer is no longer open"));
      else if (workbench.viewers.isViewerPresented(identity)) finish();
    };
    signal.addEventListener("abort", abort, { once: true });
    const removed = workbench.resources.onDidRemove(check);
    cleanups.push(
      () => signal.removeEventListener("abort", abort),
      workbench.layout.store.subscribe(check),
      workbench.pages.store.subscribe(check),
      workbench.activation.store.subscribe(check),
      workbench.fullscreen.store.subscribe(check),
      () => removed.dispose(),
    );
    if (signal.aborted) abort();
    else check();
  });
