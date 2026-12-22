import { watchAnchor } from "./anchor";

// Only demo runtimes include this script. The Dev tools webview uses it to
// offer replay even after the host has dismissed the last tip.
document.documentElement.dataset.psdevTour = "";

// This runs inside a sandboxed preview webview. Only the parent can ask it to
// track a control, and the reply never contains DOM content or input values.
window.addEventListener("message", (event) => {
  const port = event.ports[0];
  if (
    event.source !== window.parent ||
    !port ||
    event.data?.kind !== "psdev.tour" ||
    typeof event.data.target !== "string"
  )
    return;
  // Consecutive steps can share a webview. Each port owns its own watcher.
  const mode = event.data.mode === "observe" ? "observe" : "active";
  const stop = watchAnchor(event.data.target, (message) => port.postMessage(message), mode);
  port.onmessage = () => {
    stop();
    port.close();
  };
});
