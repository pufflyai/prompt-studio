import { Button } from "@ui-sdk/react/button";
import { ChevronUpIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useContext, useId, useState } from "react";
import { DiffEditor } from "@/components/diff-viewer/lazy-diff-editor";
import { ImageViewer } from "@/components/image-viewer/image-viewer";
import { ResourceBadge } from "@/components/primitives/resource-badge";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { SimpleCard, SimpleCardBody } from "@/components/primitives/simple-card";
import type { ChatLinkProps } from "../links/chat-link";
import { ChatLinkAnchor } from "../links/chat-link-anchor";
import { ChatLinkProvider, useChatLinkHandler } from "../links/chat-link-context";
import type { IconName } from "../utils/get-icon";
import { ChatToolExpansionContext } from "./chat-tool-expansion";
import { IndicatorView } from "./timeline-indicator";
import { TitleInline } from "./timeline-title";
import { QuestionFormBlockView, TodoListBlockView } from "./timeline-tool-blocks";

import "./chat-timeline.css";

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
      viewportProps={{ role: "region", "aria-label": language ? `${language} code block` : "Code block" }}
      style={{
        backgroundColor: "var(--pstdio-code-block-background, var(--ui-muted))",
        color: "var(--ui-muted-foreground)",
        borderStyle: "solid",
        borderWidth: "1px",
        borderColor: "var(--pstdio-border-subtle)",
        borderRadius: "var(--pstdio-radius-md, 0.75rem)",
      }}
    >
      <pre className="pstdio-chat-tool-code">
        <code>{code}</code>
      </pre>
    </ScrollArea>
  );
}

function BlockView({ b, onOpenFile }: { b: Block; onOpenFile?: (filePath: string) => void }) {
  switch (b.type) {
    case "comment":
      return (
        <SimpleCard>
          <SimpleCardBody>
            {b.text}
            {b.reactions?.clap ? (
              <div className="pstdio-chat-tool-reactions">
                <Button data-size="xs">👏 {b.reactions.clap}</Button>
              </div>
            ) : null}
          </SimpleCardBody>
        </SimpleCard>
      );
    case "code":
      return <CodeBlock language={b.language} code={b.code} />;
    case "diff":
      return (
        <div className="pstdio-chat-tool-diff">
          <DiffEditor
            original={b.original}
            modified={b.modified}
            language={b.language}
            sideBySide={b.sideBySide ?? false}
            disableScroll={true}
          />
        </div>
      );
    case "text":
      return <p className="pstdio-chat-tool-text">{b.text}</p>;
    case "todo-list":
      return <TodoListBlockView items={b.items} />;
    case "question-form":
      return <QuestionFormBlockView questions={b.questions} />;
    case "references":
      return (
        <div className="pstdio-chat-tool-references">
          {b.references.map((ref) => (
            <ChatLinkAnchor key={ref} candidate={{ source: ref, origin: "tool" }}>
              <ResourceBadge fileName={ref} />
            </ChatLinkAnchor>
          ))}
        </div>
      );
    case "image":
      if (!b.src.trim()) return null;
      return (
        <figure className="pstdio-chat-tool-figure">
          <ImageViewer images={[{ src: b.src, alt: b.alt }]}>
            <button type="button" className="pstdio-chat-tool-image" aria-label={`View ${b.alt || "image"}`}>
              <img src={b.src} alt={b.alt} />
            </button>
          </ImageViewer>
          {b.caption ? <figcaption>{b.caption}</figcaption> : null}
        </figure>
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
  const detailsId = useId();
  return (
    <li className="pstdio-chat-tool-row" data-open={isOpen || undefined}>
      <div className="pstdio-chat-tool-connector">
        <IndicatorView ind={item.indicator} />
      </div>
      <div className="pstdio-chat-tool-content">
        {item.title.length > 0 && (
          // biome-ignore lint/a11y/noStaticElementInteractions: The title extends pointer access to the adjacent details button.
          // biome-ignore lint/a11y/useKeyWithClickEvents: Use the details button for keyboard access.
          <div
            className="pstdio-chat-tool-title"
            data-expandable={canExpand || undefined}
            onClick={canExpand ? () => onToggle(itemKey) : undefined}
          >
            <span className="pstdio-chat-tool-title-segments">
              {item.title.map((seg, i) => (
                <TitleInline key={i} seg={seg} isClickable={canExpand} onOpenFile={onOpenFile} />
              ))}
            </span>
            {canExpand ? (
              <button
                className="pstdio-chat-tool-toggle"
                type="button"
                aria-label={isOpen ? "Hide tool details" : "Show tool details"}
                aria-controls={detailsId}
                aria-expanded={isOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggle(itemKey);
                }}
              >
                <ChevronUpIcon size={12} aria-hidden />
              </button>
            ) : null}
          </div>
        )}
        {hasBlocks ? (
          <div id={detailsId} hidden={!isOpen}>
            {isOpen ? item.blocks?.map((block, i) => <BlockView key={i} b={block} onOpenFile={onOpenFile} />) : null}
          </div>
        ) : null}
      </div>
    </li>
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
    <ul className="pstdio-chat-tool-timeline">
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
    </ul>
  );
}
