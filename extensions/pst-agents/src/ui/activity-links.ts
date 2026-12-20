import { type ChatLinkCandidate, type ChatLinkHandler, parseChatLink } from "@pstdio/ui/chat-ui";

// This view runs on its own origin and cannot tell a dashboard URL from another site with a
// /projects/ path, so the host decides: it opens its own pages in the app and other sites in a browser.
const dashboardUrl = (href: string) => {
  try {
    const url = new URL(href);
    return /^https?:$/.test(url.protocol) && url.pathname.startsWith("/projects/") ? href : undefined;
  } catch {
    return undefined;
  }
};

const destination = (candidate: ChatLinkCandidate) => {
  const parsed = parseChatLink(candidate);
  if (parsed?.kind === "page" && parsed.href.startsWith("/projects/")) return { href: parsed.href };
  if (parsed?.kind === "resource") return { href: parsed.uri };
  if (parsed?.kind === "external") {
    const href = dashboardUrl(parsed.href);
    return href ? { href, web: true } : undefined;
  }
  if (parsed?.kind === "invalid") return { error: parsed.reason };
  if (parsed?.kind === "file") return { error: "Workspace file links cannot open from Supervisor Activity." };
};

/**
 * Open Prompt Studio links in Supervisor replies through the host instead of window.open,
 * which would leave the app. Web links keep the document renderer's behavior.
 */
export const createActivityLinks = (
  open: (href: string) => Promise<void>,
  onError: (message: string) => void,
): ChatLinkHandler => ({
  // A dashboard URL keeps its native anchor for copying; watchActivityLinks routes its modified clicks.
  resolveHref: (candidate) => {
    const target = destination(candidate);
    return target && "web" in target ? (target.href ?? null) : null;
  },
  resolveResource: async (candidate) => {
    const target = destination(candidate);
    return target?.href ? { href: "web" in target ? target.href : null } : null;
  },
  describe: (candidate) => `Open ${candidate.source}`,
  async open(candidate) {
    const target = destination(candidate);
    if (!target) return;
    if (!target.href) return onError(target.error ?? "This link cannot open here.");
    try {
      await open(target.href);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  },
});

// A modified primary click or a middle click opens a link elsewhere. A right click only opens the menu.
/** The Activity message a link was followed from: a turn's prompt or its answer, which share the turn ID. */
export interface ActivitySource {
  id: string;
  part: "prompt" | "answer";
}

const modified = (event: MouseEvent) =>
  event.type === "auxclick"
    ? event.button === 1
    : event.button === 0 && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/**
 * Report which Activity message a link was activated from, and send modified clicks on
 * dashboard URLs to the host. The renderer leaves those to the browser, which would open
 * a Prompt Studio page outside the app.
 */
export const watchActivityLinks = (
  target: Pick<Window, "addEventListener" | "removeEventListener">,
  handler: Pick<ChatLinkHandler, "open">,
  onSource: (source: ActivitySource) => void,
) => {
  const item = (event: Event) =>
    (event.target instanceof Element ? event.target : null)?.closest<HTMLElement>("[data-activity-item]");
  const record = (event: Event) => {
    const { activityItem: id, activityPart: part } = item(event)?.dataset ?? {};
    if (id) onSource({ id, part: part === "prompt" ? "prompt" : "answer" });
  };
  const click = (event: Event) => {
    if (!(event instanceof MouseEvent) || !modified(event) || !item(event)) return;
    const href = (event.target as Element).closest("a[href]")?.getAttribute("href");
    if (!href || !dashboardUrl(href)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    record(event);
    void handler.open({ source: href, origin: "markdown" });
  };
  const listeners = [
    ["pointerdown", record],
    ["keydown", record],
    ["click", click],
    ["auxclick", click],
  ] as const;
  // Capture on the window runs before the renderer's own link handling.
  for (const [type, listener] of listeners) target.addEventListener(type, listener, true);
  return () => {
    for (const [type, listener] of listeners) target.removeEventListener(type, listener, true);
  };
};
