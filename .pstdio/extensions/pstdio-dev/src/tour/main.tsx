import { ChakraProvider, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import type { Tour } from "./model";
import { PreviewTour } from "./preview-tour";

declare const PREVIEW_TOUR: Tour;
const mount = document.createElement("div");
document.body.append(mount);
const root = createRoot(mount);
let run = 0;
const close = () => root.render(null);
const start = () => {
  run++;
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
  const trigger = document.querySelector<HTMLElement>(
    '[data-status-bar-item="pstdio.dev.status-bar-item.feature-flags"][aria-expanded="true"]',
  );
  if (!trigger) return;
  trigger.click();
  trigger.focus({ preventScroll: true });
  start();
});
start();
