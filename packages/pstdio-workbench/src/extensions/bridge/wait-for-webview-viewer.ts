import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../core";

const watchPresentation = (workbench: WorkbenchCore, check: () => void) => [
  workbench.layout.store.subscribe(check),
  workbench.pages.store.subscribe(check),
  workbench.resources.preview.store.subscribe(check),
  workbench.activation.store.subscribe(check),
  workbench.fullscreen.store.subscribe(check),
];

/** A result can present UI only when the caller stayed visible from admission to completion. */
export const captureWebviewPresentation = (workbench: WorkbenchCore, identity?: PlacementIdentity) => {
  const projectId = workbench.pages.store.getState().projectId;
  const exposed = () =>
    workbench.activation.isActive() &&
    workbench.pages.store.getState().projectId === projectId &&
    (!identity || workbench.viewers.isViewerPresented(identity));
  let current = exposed();
  const dispose = () => {
    for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
  };
  const subscriptions = current
    ? watchPresentation(workbench, () => {
        if (exposed()) return;
        current = false;
        dispose();
      })
    : [];
  return { isCurrent: () => current && exposed(), dispose };
};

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
      ...watchPresentation(workbench, check),
      () => removed.dispose(),
    );
    if (signal.aborted) abort();
    else check();
  });
