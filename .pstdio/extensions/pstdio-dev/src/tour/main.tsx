import { ChakraProvider, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import type { Tour } from "./model";
import { PreviewTour } from "./preview-tour";

declare const PREVIEW_TOUR: Tour;
// A dashboard action can reload the preview and run this entry point again.
const closedKey = `psdev.tour.closed:${JSON.stringify(PREVIEW_TOUR)}`;
const wasClosed = () => {
  try {
    return sessionStorage.getItem(closedKey) === "1";
  } catch {
    return false;
  }
};
const mount = document.createElement("div");
document.body.append(mount);
const root = createRoot(mount);
let run = 0;
const devTools = '[data-status-bar-item="pstdio.dev.status-bar-item.feature-flags"]';
let previous: HTMLElement | null = null;
const rememberFocus = () => {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body && !mount.contains(el)) previous = el;
};
const close = () => {
  try {
    sessionStorage.setItem(closedKey, "1");
  } catch {
    // Storage may be disabled. Still close the current tour.
  }
  document.removeEventListener("focusin", rememberFocus, true);
  if (mount.contains(document.activeElement)) {
    previous?.focus({ preventScroll: true });
    if (mount.contains(document.activeElement))
      document.querySelector<HTMLElement>(devTools)?.focus({ preventScroll: true });
  }
  previous = null;
  root.render(null);
};
const start = () => {
  run++;
  rememberFocus();
  document.addEventListener("focusin", rememberFocus, true);
  root.render(
    <ChakraProvider value={psTheme}>
      <PreviewTour key={run} tour={PREVIEW_TOUR} onClose={close} />
    </ChakraProvider>,
  );
};

window.addEventListener("message", (event) => {
  if (event.data?.kind !== "psdev.tour.restart") return;
  // Sandboxed views have opaque origins. Accept replay only from the open Dev tools widget.
  const frame = document.querySelector<HTMLIFrameElement>(
    '[data-workbench-view="pstdio.dev.view.feature-flag-controls"] iframe',
  );
  if (!frame?.contentWindow || event.source !== frame.contentWindow || frame.closest("[inert]")) return;
  const trigger = document.querySelector<HTMLElement>(`${devTools}[aria-expanded="true"]`);
  if (!trigger) return;
  trigger.click();
  trigger.focus({ preventScroll: true });
  start();
});
if (!wasClosed()) start();
