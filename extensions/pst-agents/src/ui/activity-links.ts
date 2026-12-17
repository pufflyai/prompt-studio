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
  // A web address keeps its native anchor, so modified clicks and copying still work.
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
