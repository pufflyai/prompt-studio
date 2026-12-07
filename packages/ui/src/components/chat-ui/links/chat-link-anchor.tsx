import type { ReactNode } from "react";
import { type ChatLinkCandidate, isGuessedChatLink, parseChatLink } from "./chat-link";
import { useChatLinkHandler } from "./chat-link-context";
import { useChatResource } from "./use-chat-resource";
import "./chat-resource-link.css";

export const ChatLinkAnchor = (props: {
  candidate: ChatLinkCandidate;
  children: ReactNode;
  resolvedHref?: string | null;
}) => {
  const { candidate, children, resolvedHref } = props;
  const handler = useChatLinkHandler();
  const resource = useChatResource(candidate, resolvedHref === undefined);
  const parsed = parseChatLink(candidate, typeof window === "undefined" ? undefined : window.location.origin);
  if (resolvedHref === undefined && !resource && isGuessedChatLink(candidate)) return children;
  let href = resolvedHref;
  if (href === undefined) href = resource ? resource.href : handler?.resolveHref(candidate);
  if (!handler || !parsed || (parsed.kind === "external" && !href)) return children;
  if (!href) {
    return (
      <button
        type="button"
        className="pstdio-chat-resource-link"
        onClickCapture={(event) => {
          event.stopPropagation();
          void handler.open(candidate);
        }}
      >
        {children}
      </button>
    );
  }
  return (
    <a
      className="pstdio-chat-resource-link"
      href={href}
      onClickCapture={(event) => {
        event.stopPropagation();
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        void handler.open(candidate);
      }}
    >
      {children}
    </a>
  );
};
