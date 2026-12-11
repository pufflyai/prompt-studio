import { Box, Button, Image, Text } from "@chakra-ui/react";
import {
  $applyNodeReplacement,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  DecoratorNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type Spread,
} from "lexical";
import { type ReactNode, useEffect, useState } from "react";
import { capturedChatImageSource, useChatImageSources } from "@/components/chat-ui/links/chat-image-sources";
import type { ChatLinkHandler } from "@/components/chat-ui/links/chat-link";
import { useChatLinkHandler } from "@/components/chat-ui/links/chat-link-context";
import { resolveMarkdownUrl } from "../markdown-url";
import { useMarkdownUrlResolver } from "../markdown-url-context";
import { useMarkdownFileImage } from "../use-markdown-file-image";

export type SerializedMarkdownImageNode = Spread<
  { source: string; alt: string; title: string | null },
  SerializedLexicalNode
>;

interface MarkdownImageProps {
  source: string;
  alt: string;
  title: string | null;
  onLoad?: () => void;
}

interface MarkdownImageFallbackProps {
  alt: string;
  unreadable: boolean;
  retry?: () => void;
  retrying: boolean;
}

const MarkdownImageFallback = ({ alt, unreadable, retry, retrying }: MarkdownImageFallbackProps) => {
  const name = alt || "Image";
  const characters = Array.from(name);
  const shortened = (retry || unreadable) && characters.length > 40;
  const label = shortened ? `${characters.slice(0, 23).join("")}…${characters.slice(-16).join("")}` : name;
  return (
    <Box
      as="span"
      display="inline-block"
      maxWidth="full"
      paddingX="xs"
      paddingY="2xs"
      background="bg.muted"
      borderRadius="sm"
    >
      <Text
        as="span"
        textStyle="label/S/regular"
        color="fg.muted"
        overflowWrap="anywhere"
        title={shortened ? name : undefined}
      >
        {label}
        {unreadable ? " (unavailable)" : ""}
      </Text>
      {retry ? (
        <Button
          size="xs"
          variant="ghost"
          marginStart="xs"
          onKeyDownCapture={(event) => {
            // Keep the editor from consuming the button's activation keys.
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}
          onClick={retrying ? undefined : retry}
          aria-disabled={retrying || undefined}
          aria-label={`Retry loading ${alt || "image"}`}
        >
          Retry
        </Button>
      ) : null}
    </Box>
  );
};

export const MarkdownImage = (props: MarkdownImageProps) => {
  const { source, alt, title, onLoad } = props;
  const resolver = useMarkdownUrlResolver();
  const handler = useChatLinkHandler();
  const captured = capturedChatImageSource(useChatImageSources(), source, handler);
  const [loaded, setLoaded] = useState<{ source: string; handler: ChatLinkHandler; value: string | null }>();
  const direct = captured ?? resolveMarkdownUrl(source, "image", resolver);
  const { url: file, retry, retrying } = useMarkdownFileImage(source, direct);
  const [unreadableFile, setUnreadableFile] = useState<string>();
  const resolved =
    direct ??
    file ??
    (loaded?.source === source && loaded.handler === handler && loaded.value
      ? resolveMarkdownUrl(loaded.value, "image")
      : null);
  useEffect(() => {
    if (direct || file || !handler?.resolveImageSource) return;
    let current = true;
    void handler
      .resolveImageSource(source)
      .catch(() => null)
      .then((value) => {
        if (current) setLoaded({ source, handler, value });
      });
    return () => {
      current = false;
    };
  }, [direct, file, source, handler]);

  const unreadable = Boolean(file && unreadableFile === file);
  if (!resolved || unreadable) {
    return <MarkdownImageFallback alt={alt} unreadable={unreadable} retry={retry} retrying={retrying} />;
  }

  return (
    <Image
      src={resolved}
      alt={alt}
      title={title ?? undefined}
      loading="lazy"
      referrerPolicy="no-referrer"
      onLoad={file ? undefined : onLoad}
      onError={file ? () => setUnreadableFile(file) : undefined}
    />
  );
};

export class MarkdownImageNode extends DecoratorNode<ReactNode> {
  __source: string;
  __alt: string;
  __title: string | null;

  static getType() {
    return "markdown-image";
  }

  static clone(node: MarkdownImageNode) {
    return new MarkdownImageNode(node.__source, node.__alt, node.__title, node.__key);
  }

  constructor(source: string, alt: string, title: string | null = null, key?: NodeKey) {
    super(key);
    this.__source = source;
    this.__alt = alt;
    this.__title = title;
  }

  createDOM() {
    return document.createElement("span");
  }

  updateDOM() {
    return false;
  }

  isInline() {
    return true;
  }

  getSource() {
    return this.__source;
  }

  getAlt() {
    return this.__alt;
  }

  getTitle() {
    return this.__title;
  }

  getTextContent() {
    return this.__alt;
  }

  exportJSON(): SerializedMarkdownImageNode {
    return {
      type: "markdown-image",
      version: 1,
      source: this.__source,
      alt: this.__alt,
      title: this.__title,
    };
  }

  static importJSON(node: SerializedMarkdownImageNode) {
    return $createMarkdownImageNode(node.source, node.alt, node.title);
  }

  decorate(editor: LexicalEditor) {
    const keepFollowingSelectionVisible = () => {
      if (!editor.isEditable()) return;

      let selectedBlockKey: NodeKey | null = null;
      editor.getEditorState().read(() => {
        const selection = $getSelection();
        const imageNode = $getNodeByKey(this.getKey());
        if (!$isRangeSelection(selection) || !selection.isCollapsed() || !imageNode) return;

        const imageBlock = imageNode.getTopLevelElement();
        const followingBlock = imageBlock?.getNextSibling();
        const followingBlockKey = followingBlock?.getKey();
        const selectionBlock = selection.anchor.getNode().getTopLevelElement();
        if (followingBlockKey && followingBlockKey === selectionBlock?.getKey()) {
          selectedBlockKey = followingBlockKey;
        }
      });

      const blockKey = selectedBlockKey;
      if (!blockKey) return;
      requestAnimationFrame(() => {
        editor.getElementByKey(blockKey)?.scrollIntoView({ block: "end" });
      });
    };

    return (
      <MarkdownImage
        source={this.__source}
        alt={this.__alt}
        title={this.__title}
        onLoad={keepFollowingSelectionVisible}
      />
    );
  }
}

export const $createMarkdownImageNode = (source: string, alt: string, title: string | null = null) =>
  $applyNodeReplacement(new MarkdownImageNode(source, alt, title));

export const $isMarkdownImageNode = (node: LexicalNode | null | undefined): node is MarkdownImageNode =>
  node instanceof MarkdownImageNode;
