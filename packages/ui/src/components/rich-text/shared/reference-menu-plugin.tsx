import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import {
  $createTextNode,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  KEY_DOWN_COMMAND,
  PASTE_COMMAND,
} from "lexical";
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { type ReferenceSearch, ReferenceSearchContext, type ReferenceSuggestion } from "./reference-context";
import { ReferenceList } from "./reference-list";
import { $referencePrefix } from "./reference-prefix";
import { $createResourceReferenceNode } from "./resource-reference-node";

export class ReferenceOption extends MenuOption {
  readonly suggestion: ReferenceSuggestion;
  constructor(suggestion: ReferenceSuggestion) {
    super(suggestion.id);
    this.suggestion = suggestion;
  }
}

const groupOptions = (options: Iterable<ReferenceOption>, order: Map<string, ReferenceOption[]>) => {
  // Keep navigation and the visual order identical, including when a page adds to an earlier group.
  // A group keeps the place where it first appeared, so later sources never push visible rows down.
  for (const group of order.values()) group.length = 0;
  for (const option of options) {
    const name = option.suggestion.group ?? option.suggestion.description;
    const group = order.get(name) ?? [];
    group.push(option);
    order.set(name, group);
  }
  return [...order.values()].flat();
};

type DraftProps = { readDraft?: () => string };
const ReferenceMenu = ({ search, readDraft }: DraftProps & { search: ReferenceSearch }) => {
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<{ query: string; options: ReferenceOption[]; more?: () => void }>();
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const options = new Map<string, ReferenceOption>();
    // Keep a row's option while partial results arrive so the highlight stays on it.
    const made = new Map<string, ReferenceOption>();
    const optionFor = (item: ReferenceSuggestion) => {
      const known = made.get(item.id);
      const option =
        known?.suggestion.label === item.label && known.suggestion.detail === item.detail
          ? known
          : new ReferenceOption(item);
      made.set(item.id, option);
      return option;
    };
    const order = new Map<string, ReferenceOption[]>();
    const seenPages = new Set<string>();
    let loading = false;
    const fetchPage = async (cursors?: ReadonlyMap<string, string>) => {
      if (loading || controller.signal.aborted) return;
      loading = true;
      const next = new Map<string, string>();
      const earlier = [...options.values()];
      // Show each source as it answers. The settled page replaces these rows.
      const progress = (partial: ReferenceSuggestion[]) => {
        if (controller.signal.aborted) return;
        const shown = new Map(earlier.map((option) => [option.key, option]));
        for (const item of partial) if (!shown.has(item.id)) shown.set(item.id, optionFor(item));
        setResults({ query, options: groupOptions(shown.values(), order) });
      };
      const items = await search(query, controller.signal, { cursors, next, progress }).catch(() => []);
      loading = false;
      if (controller.signal.aborted) return;
      for (const item of items) if (!options.has(item.id)) options.set(item.id, optionFor(item));
      const key = JSON.stringify([...next]);
      const more = next.size && !seenPages.has(key) ? () => void fetchPage(next) : undefined;
      seenPages.add(key);
      setResults({ query, options: groupOptions(options.values(), order), more });
    };
    const timer = setTimeout(() => void fetchPage(), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, search]);
  // Keep the last rows mounted, but never let Enter or Tab select a stale result.
  const pending = results?.query !== query;
  const rows = results?.options ?? [];
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (query === null || (!pending && rows.length)) return;
    // Lexical passes Enter through when it has no selectable option. Keep the draft in that case.
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event) => {
        if (
          event.isComposing ||
          event.shiftKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          (event.key !== "Enter" && (!pending || event.key !== "Tab"))
        )
          return false;
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, pending, query, rows.length]);
  return (
    <LexicalTypeaheadMenuPlugin<ReferenceOption>
      options={pending ? [] : rows}
      commandPriority={COMMAND_PRIORITY_HIGH}
      onQueryChange={setQuery}
      onClose={() => {
        setQuery(null);
        setResults(undefined);
      }}
      triggerFn={(text) => {
        const token = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u.exec(text)?.[1];
        if (token === undefined) return null;
        return { leadOffset: text.length - token.length - 1, matchingString: token, replaceableString: `#${token}` };
      }}
      onSelectOption={(option, node, close) => {
        if (node) {
          const prefix = $referencePrefix(node, readDraft);
          if (prefix === null) return close();
          const { label, icon, target, select } = option.suggestion;
          const text = select(prefix, node.getTextContent());
          const reference = $createResourceReferenceNode({ text, icon, label, target });
          node.replace(reference);
          reference.insertAfter($createTextNode(" ")).selectEnd();
        }
        close();
      }}
      menuRenderFn={(anchor, { selectedIndex, setHighlightedIndex, selectOptionAndCleanUp }) =>
        anchor.current
          ? createPortal(
              <ReferenceList
                anchor={anchor}
                options={rows}
                pending={pending}
                more={pending ? undefined : results?.more}
                selectedIndex={selectedIndex}
                onHighlight={setHighlightedIndex}
                onSelect={selectOptionAndCleanUp}
              />,
              anchor.current,
            )
          : null
      }
    />
  );
};
export const ReferenceMenuPlugin = (props: DraftProps) => {
  const [editor] = useLexicalComposerContext();
  const references = useContext(ReferenceSearchContext);
  const search = references?.search;
  const beforePaste = references?.beforePaste;
  useEffect(() => {
    if (!beforePaste) return;
    // Identical prepends and appends produce the same string. Bound the common
    // prefix with the actual caret before Lexical inserts clipboard content.
    return editor.registerCommand(
      PASTE_COMMAND,
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
        const node = selection.anchor.getNode();
        if ($isTextNode(node) && node.isSimpleText()) {
          const prefix = $referencePrefix(node, props.readDraft, selection.anchor.offset);
          if (prefix !== null) beforePaste(prefix.length);
        }
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, beforePaste, props.readDraft]);
  return search ? <ReferenceMenu search={search} {...props} /> : null;
};
