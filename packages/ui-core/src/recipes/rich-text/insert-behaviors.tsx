import { $createCodeNode, $isCodeNode } from "@lexical/code";
import { $createLinkNode, $isLinkNode } from "@lexical/link";
import { $createHorizontalRuleNode } from "@lexical/react/LexicalHorizontalRuleNode";
import { LexicalTypeaheadMenuPlugin, MenuOption, type TriggerFn } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import {
  $createParagraphNode,
  $createTextNode,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  type TextNode,
} from "lexical";
import { Code2, Link as LinkIcon, type LucideIcon, Minus } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { EmptyState } from "../../components/feedback";
import type { RichTextBehavior } from "./behaviors";
import { safeLink } from "./markdown";

export interface RichTextResource {
  label: string;
  href: string;
}

export type RichTextResourceSearch = (
  query: string,
  signal: AbortSignal,
) => readonly RichTextResource[] | Promise<readonly RichTextResource[]>;

const matchCommand: TriggerFn = (text) => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const block = selection.anchor.getNode().getParent();
  // Only replace an entire paragraph. Paths, URLs and text after the caret stay intact.
  if (!$isParagraphNode(block) || block.getTextContent() !== text || !/^\/[\w -]*$/.test(text)) return null;
  return { leadOffset: 0, matchingString: text.slice(1), replaceableString: text };
};

const matchResource: TriggerFn = (text) => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || selection.hasFormat("code")) return null;
  if (
    selection.anchor
      .getNode()
      .getParents()
      .some((node) => $isCodeNode(node) || $isLinkNode(node))
  )
    return null;
  const match = /(?:^|\s)@([^\s@]*)$/.exec(text);
  if (!match) return null;
  const query = match[1];
  return { leadOffset: text.length - query.length - 1, matchingString: query, replaceableString: `@${query}` };
};

class InsertOption extends MenuOption {
  constructor(
    readonly label: string,
    readonly insert: (node: TextNode) => void,
    key = label,
    readonly Icon: LucideIcon = LinkIcon,
  ) {
    super(key);
  }
}

const InsertMenu = ({
  trigger,
  options,
  onQueryChange,
  message,
}: {
  trigger: TriggerFn;
  options: InsertOption[];
  onQueryChange: (query: string | null) => void;
  message: string;
}) => (
  <LexicalTypeaheadMenuPlugin
    triggerFn={trigger}
    options={options}
    onQueryChange={onQueryChange}
    anchorClassName="pstdio-rich-insert-anchor"
    onSelectOption={(option, node, close) => {
      if (node) option.insert(node);
      close();
    }}
    menuRenderFn={(anchor, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) =>
      anchor.current &&
      createPortal(
        <div className="pstdio-rich-insert-menu">
          {options.length === 0 && <EmptyState role="status">{message}</EmptyState>}
          {options.map((option, index) => (
            <button
              type="button"
              key={option.key}
              role="option"
              tabIndex={-1}
              id={`typeahead-item-${index}`}
              aria-selected={index === selectedIndex}
              ref={(element) => option.setRefElement(element)}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlightedIndex(index)}
              onClick={() => selectOptionAndCleanUp(option)}
            >
              <option.Icon aria-hidden="true" />
              {option.label}
            </button>
          ))}
        </div>,
        anchor.current,
      )
    }
  />
);

function SlashCommands({ divider }: { divider: boolean }) {
  const [query, setQuery] = useState<string | null>(null);
  const [commands] = useState(() => [
    new InsertOption(
      "Code block",
      (node) => {
        const block = $createCodeNode();
        node.getParentOrThrow().replace(block);
        block.selectStart();
      },
      "code",
      Code2,
    ),
    new InsertOption(
      "Divider",
      (node) => {
        const rule = $createHorizontalRuleNode();
        node.getParentOrThrow().replace(rule);
        rule.insertAfter($createParagraphNode()).selectStart();
      },
      "divider",
      Minus,
    ),
  ]);
  const term = (query ?? "").toLowerCase();
  const options = commands.filter(
    (command) => (divider || command.key !== "divider") && command.label.toLowerCase().includes(term),
  );
  return (
    <InsertMenu trigger={matchCommand} options={options} onQueryChange={setQuery} message="No matching commands" />
  );
}

export const createSlashCommandBehavior = ({ divider = true } = {}): RichTextBehavior => ({
  id: "slash-commands",
  Plugin: () => <SlashCommands divider={divider} />,
});

export const slashCommandBehavior = createSlashCommandBehavior();

function ResourceReferences({ search }: { search: RichTextResourceSearch }) {
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<{
    query: string;
    items: readonly RichTextResource[];
    failed?: boolean;
  } | null>(null);
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    async function lookup(value: string) {
      try {
        const items = await search(value, controller.signal);
        if (!controller.signal.aborted) setResults({ query: value, items });
      } catch {
        if (!controller.signal.aborted) setResults({ query: value, items: [], failed: true });
      }
    }
    void lookup(query);
    return () => controller.abort();
  }, [query, search]);
  const current = results?.query === query ? results : null;
  const options = (current?.items ?? [])
    .filter((resource) => safeLink(resource.href))
    .map(
      (resource) =>
        new InsertOption(
          resource.label,
          (node) => {
            const link = $createLinkNode(resource.href).append($createTextNode(resource.label));
            node.replace(link);
            link.insertAfter($createTextNode(" ")).selectEnd();
          },
          resource.href,
        ),
    );
  let message = "Searching resources…";
  if (current) message = current.failed ? "Could not load resources" : "No matching resources";
  return <InsertMenu trigger={matchResource} options={options} onQueryChange={setQuery} message={message} />;
}

export const createResourceReferenceBehavior = (search: RichTextResourceSearch): RichTextBehavior => ({
  id: "resource-references",
  Plugin: () => <ResourceReferences search={search} />,
});
