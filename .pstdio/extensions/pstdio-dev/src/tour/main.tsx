import { ChakraProvider, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import type { Tour, TourChoice } from "./model";
import { PreviewTour } from "./preview-tour";

declare const PREVIEW_TOURS: Tour[];
const seenKey = "psdev.tour.seen";
const mount = document.createElement("div");
document.body.append(mount);
const root = createRoot(mount);
let run = 0;
const devTools = '[data-status-bar-item="pstdio.dev.status-bar-item.feature-flags"]';
// With several tours, the first tip only shows where to choose one.
const welcome: Tour =
  PREVIEW_TOURS.length === 1
    ? PREVIEW_TOURS[0]
    : {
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
const readSeen = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(seenKey) ?? "[]");
  } catch {
    return [];
  }
};
const devToolsFrame = () =>
  document.querySelector<HTMLIFrameElement>('[data-workbench-view="pstdio.dev.view.feature-flag-controls"] iframe');
const sendTours = () => {
  const seen = readSeen();
  const tours: TourChoice[] = PREVIEW_TOURS.map(({ title, reference }) => ({
    title,
    reference,
    seen: !!title && seen.includes(title),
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
const finish = (tour: Tour) => {
  close();
  if (!tour.title) return;
  try {
    sessionStorage.setItem(seenKey, JSON.stringify([...new Set([...readSeen(), tour.title])]));
  } catch {
    // Storage may be disabled. The tour still closes.
  }
  sendTours();
};
const start = (tour: Tour) => {
  run++;
  rememberFocus();
  document.addEventListener("focusin", rememberFocus, true);
  root.render(
    <ChakraProvider value={psTheme}>
      <PreviewTour key={run} tour={tour} onClose={() => finish(tour)} />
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
  start(tour);
});
start(welcome);
