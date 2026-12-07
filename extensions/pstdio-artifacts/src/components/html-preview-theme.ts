import { nativeScrollbarCss, nativeScrollbarThemeTokens } from "@pstdio/ui/scrollbars";

const previewThemeTokens = {
  "--artifact-bg": "--ui-background",
  "--artifact-surface": "--ui-muted",
  "--artifact-fg": "--ui-foreground",
  "--artifact-muted": "--ui-muted-foreground",
  "--artifact-border": "--ui-border",
  "--artifact-accent": "--pstdio-fg-info",
  "--artifact-font": "--ui-font-sans",
};

export const readPreviewTheme = () => {
  const computed = getComputedStyle(document.documentElement);
  const mode = computed.colorScheme === "dark" ? ("dark" as const) : ("light" as const);
  const tokens = Object.entries(previewThemeTokens).map(([name, token]) => [
    name,
    computed.getPropertyValue(token).trim(),
  ]);
  const scrollbars = Object.entries(nativeScrollbarThemeTokens).map(([name, previousToken]) => [
    name,
    computed.getPropertyValue(name).trim() || computed.getPropertyValue(`--chakra-${previousToken}`).trim(),
  ]);
  return { mode, variables: Object.fromEntries([...tokens, ...scrollbars]) };
};

export const postPreviewTheme = (frame: HTMLIFrameElement | null, title: string) => {
  if (!frame) return;
  const theme = readPreviewTheme();
  frame.style.colorScheme = theme.mode;
  // Sandboxed documents have an opaque origin. Only the title and theme values cross this boundary.
  frame.contentWindow?.postMessage({ type: "pstdio.preview-theme", ...theme, title }, "*");
};

// This function runs inside the isolated document and must have no module dependencies.
const receivePreviewTheme = (relay = false) => {
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.data?.type !== "pstdio.preview-theme") return;
    const root = document.documentElement;
    root.dataset.theme = event.data.mode;
    root.style.colorScheme = event.data.mode;
    for (const [name, value] of Object.entries(event.data.variables)) {
      if (typeof value === "string" && value) root.style.setProperty(name, value);
    }
    if (relay) {
      const frame = document.querySelector("iframe");
      if (frame) {
        frame.title = event.data.title;
        frame.style.colorScheme = event.data.mode;
        frame.contentWindow?.postMessage(event.data, "*");
      }
    }
  });
};

export const previewThemeDocument = `<style>
:root { color-scheme: light dark; }
body {
  background: var(--artifact-bg, Canvas);
  color: var(--artifact-fg, CanvasText);
  font-family: var(--artifact-font, system-ui, sans-serif);
}
${nativeScrollbarCss}
</style><script>(${receivePreviewTheme.toString()})()</script>`;

export const previewThemeRelayDocument = `<script>(${receivePreviewTheme.toString()})(true)</script>`;
