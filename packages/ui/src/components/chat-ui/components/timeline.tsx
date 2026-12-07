import { Box, Button, Card, Timeline as ChakraTimeline, chakra, Image, Span, Stack, Text } from "@chakra-ui/react";
import { ChevronUpIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useContext, useState } from "react";
import { DiffEditor } from "@/components/diff-viewer/lazy-diff-editor";
import { ImageViewer } from "@/components/image-viewer/image-viewer";
import { ResourceBadge } from "@/components/primitives/resource-badge";
import { ScrollArea } from "@/components/primitives/scroll-area";
import type { ChatLinkProps } from "../links/chat-link";
import { ChatLinkAnchor } from "../links/chat-link-anchor";
import { ChatLinkProvider, useChatLinkHandler } from "../links/chat-link-context";
import type { IconName } from "../utils/get-icon";
import { ChatToolExpansionContext } from "./chat-tool-expansion";
import { IndicatorView } from "./timeline-indicator";
import { TitleInline } from "./timeline-title";
import { QuestionFormBlockView, TodoListBlockView } from "./timeline-tool-blocks";

const Timeline = ChakraTimeline;

export type TimelineDoc = {
  items: Item[];
};

export type Item = {
  id?: string;
  timestamp?: string;
  indicator?: Indicator;
  title: TitleSegment[];
  blocks?: Block[];
  expandable?: boolean;
};

export type Indicator =
  | { type: "icon"; icon: IconName; color?: string }
  | { type: "avatar"; src: string; alt?: string }
  | { type: "none" };

export type TitleSegment =
  | {
      kind: "text";
      text: string;
      bold?: boolean;
      muted?: boolean;
      truncate?: boolean;
      monospace?: boolean;
    }
  | { kind: "avatar"; src: string; alt?: string }
  | {
      kind: "diff";
      fileName: string;
      filePath?: string;
      additions?: number;
      deletions?: number;
    }
  | {
      kind: "link";
      text: string;
      href?: string;
      filePath?: string;
      bold?: boolean;
      muted?: boolean;
      variant?: "default" | "bubble";
    };

export type TodoListBlockItem = {
  label: string;
  checked: boolean;
};

export type QuestionFormBlockOption = {
  label: string;
  description?: string;
};

export type QuestionFormBlockQuestion = {
  id?: string;
  question: string;
  options: QuestionFormBlockOption[];
  multiple: boolean;
  required: boolean;
  allowCustomAnswer: boolean;
};

export type Block =
  | { type: "comment"; text: string; reactions?: { clap?: number } }
  | { type: "code"; language: string; code: string; editable?: boolean }
  | {
      type: "diff";
      language?: string;
      original: string;
      modified: string;
      sideBySide?: boolean;
    }
  | { type: "input"; placeholder?: string }
  | { type: "text"; text: string }
  | { type: "todo-list"; items: TodoListBlockItem[] }
  | { type: "question-form"; questions: QuestionFormBlockQuestion[] }
  | { type: "references"; references: string[] }
  | { type: "image"; src: string; alt: string; caption?: string }
  | {
      type: "component";
      render: (ctx: { onOpenFile?: (filePath: string) => void }) => ReactNode;
    };

function CodeBlock({ code, language }: { code: string; language?: string }) {
  return (
    <ScrollArea
      showHorizontalScrollbar
      showVerticalScrollbar={false}
      style={{
        backgroundColor: "var(--pstdio-code-block-background, var(--ui-muted))",
        color: "var(--ui-muted-foreground)",
        borderStyle: "solid",
        borderWidth: "1px",
        borderColor: "var(--pstdio-border-subtle)",
        borderRadius: "var(--pstdio-radius-md, 0.75rem)",
      }}
    >
      <Box
        as="pre"
        padding="sm"
        textStyle="mono/XS"
        whiteSpace="pre"
        aria-label={language ? `${language} code block` : "code block"}
      >
        <code>{code}</code>
      </Box>
    </ScrollArea>
  );
}

function BlockView({ b, onOpenFile }: { b: Block; onOpenFile?: (filePath: string) => void }) {
  switch (b.type) {
    case "comment":
      return (
        <Card.Root>
          <Card.Body>{b.text}</Card.Body>
          {b.reactions?.clap ? (
            <Card.Footer>
              <Button>👏 {b.reactions.clap}</Button>
            </Card.Footer>
          ) : null}
        </Card.Root>
      );
    case "code":
      return (
        <Card.Root border="0" padding="0">
          <Card.Body padding="0">
            <CodeBlock language={b.language} code={b.code} />
          </Card.Body>
        </Card.Root>
      );
    case "diff":
      return (
        <Card.Root border="0" padding="0">
          <Card.Body padding="0">
            <div style={{ height: "240px", minWidth: "320px", overflow: "hidden" }}>
              <DiffEditor
                original={b.original}
                modified={b.modified}
                language={b.language}
                sideBySide={b.sideBySide ?? false}
                disableScroll={true}
              />
            </div>
          </Card.Body>
        </Card.Root>
      );
    case "text":
      return (
        <Card.Root background="transparent">
          <Card.Body padding="sm">
            <Text textStyle="label/S/regular">{b.text}</Text>
          </Card.Body>
        </Card.Root>
      );
    case "todo-list":
      return <TodoListBlockView items={b.items} />;
    case "question-form":
      return <QuestionFormBlockView questions={b.questions} />;
    case "references":
      return (
        <Stack mt="xs" gap="xs" flexDir="row" flexWrap="wrap">
          {b.references.map((ref) => (
            <ChatLinkAnchor key={ref} candidate={{ source: ref, origin: "tool" }}>
              <ResourceBadge fileName={ref} />
            </ChatLinkAnchor>
          ))}
        </Stack>
      );
    case "image":
      if (!b.src.trim()) return null;
      return (
        <Card.Root border="0" padding="0" background="transparent">
          <Card.Body padding="0">
            <ImageViewer images={[{ src: b.src, alt: b.alt }]}>
              <chakra.button type="button" aria-label={`View ${b.alt || "image"}`} cursor="zoom-in" maxW="full">
                <Image
                  src={b.src}
                  alt={b.alt}
                  maxH="18rem"
                  maxW="full"
                  objectFit="contain"
                  borderRadius="sm"
                  borderWidth="1px"
                  borderColor="border.subtle"
                />
              </chakra.button>
            </ImageViewer>
            {b.caption ? (
              <Text mt="2xs" textStyle="label/XS/regular" color="fg.muted">
                {b.caption}
              </Text>
            ) : null}
          </Card.Body>
        </Card.Root>
      );
    case "component":
      return <>{b.render({ onOpenFile })}</>;
  }
}

function TimelineItemRow({
  item,
  itemKey,
  isOpen,
  canExpand,
  hasBlocks,
  onToggle,
  onOpenFile,
}: {
  item: Item;
  itemKey: string;
  isOpen: boolean;
  canExpand: boolean;
  hasBlocks: boolean;
  onToggle: (key: string) => void;
  onOpenFile?: (filePath: string) => void;
}) {
  return (
    <Timeline.Item gap="xs" key={itemKey}>
      <Timeline.Connector>
        <Timeline.Separator data-state={isOpen ? "open" : "closed"} />
        <IndicatorView ind={item.indicator} />
      </Timeline.Connector>
      <Timeline.Content h={isOpen ? "auto" : "20px"}>
        {item.title.length > 0 && (
          <Timeline.Title
            className="group"
            fontWeight="normal"
            display="flex"
            alignItems="center"
            minW="0"
            width="full"
            overflow="hidden"
            cursor={canExpand ? "pointer" : "default"}
            onClick={canExpand ? () => onToggle(itemKey) : undefined}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--pstdio-space-lg)",
                flexWrap: "nowrap",
                minWidth: 0,
                width: "100%",
              }}
            >
              <span
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--pstdio-space-md)",
                  flexWrap: "nowrap",
                  minWidth: 0,
                  flex: "1",
                  overflow: "hidden",
                }}
              >
                {item.title.map((seg, i) => (
                  <TitleInline key={i} seg={seg} isClickable={canExpand} onOpenFile={onOpenFile} />
                ))}
              </span>
              {canExpand ? (
                <Span
                  display="inline-flex"
                  alignItems="center"
                  transition="transform 200ms ease, color 200ms ease"
                  transform={isOpen ? "rotate(0deg)" : "rotate(-180deg)"}
                  color="transparent"
                  flexShrink="0"
                  _groupHover={{ color: "fg" }}
                >
                  <ChevronUpIcon size={12} />
                </Span>
              ) : null}
            </span>
          </Timeline.Title>
        )}
        {hasBlocks ? (
          <div
            style={{
              display: "grid",
              gridTemplateRows: isOpen ? "1fr" : "0fr",
              transition: "grid-template-rows 220ms ease",
            }}
          >
            {isOpen ? (
              <div
                style={{
                  overflow: "hidden",
                  opacity: "1",
                  transform: "translateY(0)",
                  transition: "opacity 200ms ease, transform 200ms ease",
                }}
              >
                {item.blocks!.map((block, i) => (
                  <div key={i}>
                    <BlockView b={block} onOpenFile={onOpenFile} />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Timeline.Content>
    </Timeline.Item>
  );
}

interface TimelineFromJSONProps extends ChatLinkProps {
  data: TimelineDoc;
  expansionKey?: string;
}

export function TimelineFromJSON(props: TimelineFromJSONProps) {
  const inherited = useChatLinkHandler();
  return (
    <ChatLinkProvider handler={props.linkHandler ?? inherited}>
      <TimelineContent {...props} />
    </ChatLinkProvider>
  );
}

function TimelineContent(props: TimelineFromJSONProps) {
  const { data, expansionKey } = props;
  const handler = useChatLinkHandler();
  const openFile = handler
    ? (path: string) => {
        void handler.open({ source: path, origin: "tool" });
      }
    : undefined;
  const expansion = useContext(ChatToolExpansionContext);
  const [expanded, setExpanded] = useState(() => expansion?.get(expansionKey ?? "") ?? new Set<string>());

  const getKey = (it: Item, idx: number) => (it.id ? `id:${it.id}` : `idx:${idx}`);

  const toggle = (key: string) => {
    const next = new Set(expanded);
    if (!next.delete(key)) next.add(key);
    if (expansion && expansionKey) {
      if (next.size) expansion.set(expansionKey, next);
      else expansion.delete(expansionKey);
    }
    setExpanded(next);
  };

  return (
    <Timeline.Root variant="tool">
      {data.items.map((item, idx) => {
        const key = getKey(item, idx);
        const hasBlocks = (item.blocks?.length ?? 0) > 0;
        const canExpand = (item.expandable ?? true) && hasBlocks;
        const isOpen = canExpand ? expanded.has(key) : hasBlocks;

        return (
          <TimelineItemRow
            key={key}
            item={item}
            itemKey={key}
            isOpen={isOpen}
            canExpand={canExpand}
            hasBlocks={hasBlocks}
            onToggle={toggle}
            onOpenFile={openFile}
          />
        );
      })}
    </Timeline.Root>
  );
}
