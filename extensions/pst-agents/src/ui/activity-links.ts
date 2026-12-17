import { type ChatLinkCandidate, type ChatLinkHandler, parseChatLink } from "@pstdio/ui/chat-ui";

// Dashboard paths and pst:// resource links name Prompt Studio destinations, possibly in another project.
// This view runs on its own origin, so the host opens them; window.open would leave the app.
const promptStudioHref = (candidate: ChatLinkCandidate) => {
  const parsed = parseChatLink(candidate);
  if (parsed?.kind === "page" && parsed.href.startsWith("/projects/")) return parsed.href;
  if (parsed?.kind === "resource") return parsed.uri;
};

/** Open Prompt Studio links in Supervisor replies through the host. Other links keep their behavior. */
export const createActivityLinks = (
  open: (href: string) => Promise<void>,
  onError: (message: string) => void,
): ChatLinkHandler => ({
  // Ordinary Markdown links, files and web links stay with the document renderer.
  resolveHref: () => null,
  resolveResource: async (candidate) => (promptStudioHref(candidate) ? { href: null } : null),
  describe: (candidate) => `Open ${candidate.source}`,
  async open(candidate) {
    const href = promptStudioHref(candidate);
    if (!href) return;
    try {
      await open(href);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  },
});
