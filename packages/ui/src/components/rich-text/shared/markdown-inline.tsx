import type { PhrasingContent } from "mdast";
import { Fragment, type ReactNode } from "react";
import { isChatWebLink, parseChatLink } from "@/components/chat-ui/links/chat-link";
import { ChatLinkAnchor } from "@/components/chat-ui/links/chat-link-anchor";
import { useChatLinkHandler } from "@/components/chat-ui/links/chat-link-context";
import { ChatWebLink } from "@/components/chat-ui/links/chat-web-link";
import "../theme/markdown-editor-presentation.css";
import { parseMarkdownInline } from "./markdown-ast";
import { resolveMarkdownUrl } from "./markdown-url";
import { useMarkdownUrlResolver } from "./markdown-url-context";
import { MarkdownImage } from "./nodes/MarkdownImageNode";
import { RawHtml } from "./nodes/RawHtmlNode";

interface MarkdownInlineProps {
  value: string;
}

interface InlineChildrenProps {
  nodes: PhrasingContent[];
}

// Bubble labels are plain text, like the message text of a link.
const plainText = (nodes: PhrasingContent[]): string =>
  nodes
    .map((node) => {
      if ("children" in node) return plainText(node.children);
      return "value" in node ? node.value : "";
    })
    .join("");

const InlineChildren = (props: InlineChildrenProps) => {
  const { nodes } = props;
  const resolver = useMarkdownUrlResolver();
  const handler = useChatLinkHandler();

  return nodes.map((node, index): ReactNode => {
    const key = `${node.type}-${index}`;

    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.value}</Fragment>;
      case "strong":
        return (
          <strong key={key} style={{ fontWeight: 600 }}>
            <InlineChildren nodes={node.children} />
          </strong>
        );
      case "emphasis":
        return (
          <em key={key}>
            <InlineChildren nodes={node.children} />
          </em>
        );
      case "delete":
        return (
          <del key={key}>
            <InlineChildren nodes={node.children} />
          </del>
        );
      case "inlineCode":
        return (
          <ChatLinkAnchor key={key} candidate={{ source: node.value, origin: "inline-code" }}>
            <code className="pstdio-markdown-inline-code">{node.value}</code>
          </ChatLinkAnchor>
        );
      case "break":
        return <br key={key} />;
      case "link": {
        const candidate = { source: node.url, origin: "markdown" as const };
        if (node.children.every((child) => child.type !== "image") && isChatWebLink(handler, candidate))
          return <ChatWebLink key={key} source={node.url} label={plainText(node.children)} />;
        const parsed = parseChatLink(candidate, typeof window === "undefined" ? undefined : window.location.origin);
        if (handler && parsed && (parsed.kind !== "external" || handler.resolveHref(candidate)))
          return (
            <ChatLinkAnchor key={key} candidate={candidate}>
              <InlineChildren nodes={node.children} />
            </ChatLinkAnchor>
          );
        const href = resolveMarkdownUrl(node.url, "link", resolver);
        if (!href) return <InlineChildren key={key} nodes={node.children} />;
        return (
          <a
            className="pstdio-markdown-inline-link"
            key={key}
            href={href}
            title={node.title ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
          >
            <InlineChildren nodes={node.children} />
          </a>
        );
      }
      case "image":
        return <MarkdownImage key={key} source={node.url} alt={node.alt ?? ""} title={node.title ?? null} />;
      case "html":
        return <RawHtml key={key} source={node.value} display="inline" />;
      case "inlineMath":
        return (
          <code className="pstdio-markdown-inline-code" key={key}>
            {node.value}
          </code>
        );
      default:
        return null;
    }
  });
};

export const MarkdownInline = (props: MarkdownInlineProps) => {
  const { value } = props;
  return <InlineChildren nodes={parseMarkdownInline(value)} />;
};
