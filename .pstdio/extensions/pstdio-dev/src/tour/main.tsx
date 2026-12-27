import { ChakraProvider, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import type { Tour, TourChoice } from "./model";
import { PreviewTour } from "./preview-tour";
import { createSeenTours } from "./seen";

declare const PREVIEW_TOURS: (Tour & { id: string })[];
const seen = createSeenTours(() => sessionStorage);
const mount = document.createElement("div");
document.body.append(mount);
const root = createRoot(mount);
let run = 0;
const devTools = '[data-status-bar-item="pstdio.dev.status-bar-item.feature-flags"]';
// With several tours, the first tip only shows where to choose one.
const welcome: Tour & { id: string } =
  PREVIEW_TOURS.length === 1
    ? PREVIEW_TOURS[0]
    : {
        id: `welcome:${PREVIEW_TOURS.map((tour) => tour.id).join(",")}`,
        title: undefined,
        reference: undefined,
        setup: "Several changes to review.",
        steps: [
          {
            target: devTools,
            view: undefined,
            action: "Open Dev tools to choose a change to review.",
            recovery: undefined,
          },
        ],
      };
const devToolsFrame = () =>
  document.querySelector<HTMLIFrameElement>('[data-workbench-view="pstdio.dev.view.feature-flag-controls"] iframe');
const sendTours = () => {
  const tours: TourChoice[] = PREVIEW_TOURS.map(({ id, title, reference }) => ({
    id,
    title,
    reference,
    seen: seen.has(id),
  }));
  devToolsFrame()?.contentWindow?.postMessage({ kind: "psdev.tour.list", tours }, "*");
};
let previous: HTMLElement | null = null;
const rememberFocus = () => {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body && !mount.contains(el)) previous = el;
};
const close = () => {
  document.removeEventListener("focusin", rememberFocus, true);
  if (mount.contains(document.activeElement)) {
    previous?.focus({ preventScroll: true });
    if (mount.contains(document.activeElement))
      document.querySelector<HTMLElement>(devTools)?.focus({ preventScroll: true });
  }
  previous = null;
  root.render(null);
};
const finish = (id: string) => {
  close();
  seen.mark(id);
  sendTours();
};
const start = (tour: Tour & { id: string }, requested = false) => {
  run++;
  rememberFocus();
  document.addEventListener("focusin", rememberFocus, true);
  root.render(
    <ChakraProvider value={psTheme}>
      <PreviewTour key={run} tour={tour} requested={requested} onClose={() => finish(tour.id)} />
    </ChakraProvider>,
  );
};

window.addEventListener("message", (event) => {
  const kind = event.data?.kind;
  if (kind !== "psdev.tour.list" && kind !== "psdev.tour.start") return;
  // Sandboxed views have opaque origins. Accept messages only from the Dev tools widget.
  const frame = devToolsFrame();
  if (!frame?.contentWindow || event.source !== frame.contentWindow) return;
  if (kind === "psdev.tour.list") return sendTours();
  const tour = PREVIEW_TOURS[event.data.index];
  if (!tour || frame.closest("[inert]")) return;
  const trigger = document.querySelector<HTMLElement>(`${devTools}[aria-expanded="true"]`);
  if (!trigger) return;
  trigger.click();
  trigger.focus({ preventScroll: true });
  start(tour, true);
});
// The widget may have requested its list before this listener loaded.
sendTours();
if (!seen.has(welcome.id)) start(welcome);
