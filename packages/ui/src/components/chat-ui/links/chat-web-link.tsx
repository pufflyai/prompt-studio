import { Globe } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { ResourceBadge } from "@/components/primitives/resource-badge";
import { Tooltip } from "@/components/primitives/tooltip";
import { resolveMarkdownUrl } from "@/components/rich-text/shared/markdown-url";
import { ChatLinkStreamingContext, useChatLinkHandler } from "./chat-link-context";
import "./chat-resource-link.css";

interface ChatWebLinkProps {
  source: string;
  label: string;
}

const SiteIcon = (props: { href: string }) => {
  const { href } = props;
  const handler = useChatLinkHandler();
  const streaming = useContext(ChatLinkStreamingContext);
  const [icon, setIcon] = useState<{ href: string; src: string | null }>();
  const [failedSrc, setFailedSrc] = useState<string>();
  useEffect(() => {
    if (streaming) return;
    let active = true;
    const show = (src: string | null) => {
      if (active) setIcon({ href, src });
    };
    void handler?.resolveIcon?.(href).then(show, () => show(null));
    return () => {
      active = false;
    };
  }, [handler, href, streaming]);
  const src = icon?.href === href ? icon.src : null;
  if (!src || src === failedSrc) return <Globe size={12} aria-hidden />;
  return <img src={src} alt="" width={12} height={12} onError={() => setFailedSrc(src)} />;
};

// Web links keep a native anchor, so new tabs, modified clicks and the desktop window-open handler still work.
// Stop click propagation before Lexical's ClickableLinkPlugin can call window.open without noopener.
export const ChatWebLink = (props: ChatWebLinkProps) => {
  const { source, label } = props;
  const href = resolveMarkdownUrl(source, "link");
  if (!href) return label;
  return (
    <Tooltip content={href}>
      <a
        className="pstdio-chat-resource-link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
      >
        <ResourceBadge fileName={label} icon={<SiteIcon href={href} />} tooltip={false} size="sm" cursor="pointer" />
      </a>
    </Tooltip>
  );
};
