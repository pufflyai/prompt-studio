import { Box, Button, Timeline as ChakraTimeline, chakra, Image, Stack, Text } from "@chakra-ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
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
import { ShellCommandText } from "./shell-command-text";
import { IndicatorView } from "./timeline-indicator";
import { TitleInline } from "./timeline-title";
import { QuestionFormBlockView, TodoListBlockView } from "./timeline-tool-blocks";
import { getWorkingStatusProps, type WorkingActivity, WorkingElapsed, WorkingGlyph } from "./working-indicator";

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
  const shell = language === "shell";
  return (
    <ScrollArea
      background={shell ? "bg.subtle" : undefined}
      borderRadius={shell ? "xs" : undefined}
      color={shell ? "fg" : "fg.muted"}
      maxH="64"
      showHorizontalScrollbar={!shell}
    >
      <Box
        as="pre"
        padding={shell ? "xs" : undefined}
        textStyle="mono/S"
        whiteSpace={shell ? "pre-wrap" : "pre"}
        overflowWrap={shell ? "anywhere" : undefined}
        aria-label={language ? `${language} code block` : "code block"}
      >
        <Box as="code">{shell ? <ShellCommandText code={code} /> : code}</Box>
      </Box>
    </ScrollArea>
  );
}

function BlockView({ b, onOpenFile }: { b: Block; onOpenFile?: (filePath: string) => void }) {
  switch (b.type) {
    case "comment":
      return (
        <Stack gap="xs" alignItems="start">
          <Text textStyle="label/S/regular">{b.text}</Text>
          {b.reactions?.clap ? (
            <Button size="xs" variant="ghost">
              👏 {b.reactions.clap}
            </Button>
          ) : null}
        </Stack>
      );
    case "code":
      return <CodeBlock language={b.language} code={b.code} />;
    case "diff":
      return (
        <Box height="240px" minW="320px" overflow="hidden">
          <DiffEditor
            original={b.original}
            modified={b.modified}
            language={b.language}
            sideBySide={b.sideBySide ?? false}
            disableScroll={true}
          />
        </Box>
      );
    case "text":
      return (
        <Text textStyle="label/S/regular" color="fg.muted">
          {b.text}
        </Text>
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
        <Box>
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
        </Box>
      );
    case "component":
      return <>{b.render({ onOpenFile })}</>;
  }
}

export interface TimelineActivity extends WorkingActivity {
  label: string;
  monospace?: boolean;
}

function TimelineItemRow({
  item,
  itemKey,
  isOpen,
  canExpand,
  hasBlocks,
  onToggle,
  onOpenFile,
  activity,
}: {
  item: Item;
  itemKey: string;
  isOpen: boolean;
  canExpand: boolean;
  hasBlocks: boolean;
  onToggle: (key: string) => void;
  onOpenFile?: (filePath: string) => void;
  activity?: TimelineActivity;
}) {
  return (
    <Timeline.Item gap="xs" key={itemKey} data-chat-activity={activity ? "" : undefined}>
      <Timeline.Connector>
        <Timeline.Separator data-state={isOpen ? "open" : "closed"} />
        {activity ? <WorkingGlyph /> : <IndicatorView ind={item.indicator} />}
      </Timeline.Connector>
      <Timeline.Content>
        {item.title.length > 0 && (
          <Timeline.Title
            className="group"
            textStyle="chat/body"
            fontWeight="normal"
            display="flex"
            alignItems="center"
            minW="0"
            width="full"
            overflow="hidden"
            cursor={canExpand ? "pointer" : "default"}
            onClick={canExpand ? () => onToggle(itemKey) : undefined}
          >
            <Box display="flex" alignItems="center" gap="sm" flexWrap="nowrap" minW="0" width="full">
              <Box
                {...getWorkingStatusProps(activity)}
                display="flex"
                alignItems="center"
                gap="xs"
                minW="0"
                overflow="hidden"
              >
                {activity ? (
                  <TitleInline
                    seg={{ kind: "text", text: activity.label, truncate: true, monospace: activity.monospace }}
                    isClickable={canExpand}
                  />
                ) : (
                  item.title.map((seg, i) => (
                    <TitleInline key={i} seg={seg} isClickable={canExpand} onOpenFile={onOpenFile} />
                  ))
                )}
              </Box>
              {activity ? <WorkingElapsed startedAt={activity.startedAt} /> : null}
              {canExpand ? (
                <chakra.button
                  type="button"
                  display="inline-flex"
                  color="fg.muted"
                  flexShrink="0"
                  cursor="pointer"
                  _hover={{ color: "fg" }}
                  focusVisibleRing="outside"
                  aria-label={isOpen ? "Hide tool details" : "Show tool details"}
                  aria-expanded={isOpen}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggle(itemKey);
                  }}
                >
                  {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </chakra.button>
              ) : null}
            </Box>
          </Timeline.Title>
        )}
        {hasBlocks ? (
          <Box display="grid" gridTemplateRows={isOpen ? "1fr" : "0fr"} transition="grid-template-rows 220ms ease">
            {isOpen ? (
              <Stack gap="xs" pt="xs" minW="0">
                {item.blocks!.map((block, i) => (
                  <Box key={i}>
                    <BlockView b={block} onOpenFile={onOpenFile} />
                  </Box>
                ))}
              </Stack>
            ) : null}
          </Box>
        ) : null}
      </Timeline.Content>
    </Timeline.Item>
  );
}

interface TimelineFromJSONProps extends ChatLinkProps {
  data: TimelineDoc;
  expansionKey?: string;
  activity?: TimelineActivity;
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
            activity={props.activity}
          />
        );
      })}
    </Timeline.Root>
  );
}
