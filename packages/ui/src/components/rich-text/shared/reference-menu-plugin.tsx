import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { $createTextNode, COMMAND_PRIORITY_CRITICAL, COMMAND_PRIORITY_HIGH, KEY_DOWN_COMMAND } from "lexical";
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { type ReferenceSearch, ReferenceSearchContext, type ReferenceSuggestion } from "./reference-context";
import { ReferenceList } from "./reference-list";
import { $referencePrefix } from "./reference-prefix";

export class ReferenceOption extends MenuOption {
  readonly suggestion: ReferenceSuggestion;
  constructor(suggestion: ReferenceSuggestion) {
    super(suggestion.id);
    this.suggestion = suggestion;
  }
}

const groupOptions = (options: Iterable<ReferenceOption>) => {
  // Keep navigation and the visual order identical, including when a page adds to an earlier group.
  const groups = new Map<string, ReferenceOption[]>();
  for (const option of options) {
    const name = option.suggestion.group ?? option.suggestion.description;
    const group = groups.get(name) ?? [];
    group.push(option);
    groups.set(name, group);
  }
  return [...groups.values()].flat();
};

type DraftProps = { readDraft?: () => string };
const ReferenceMenu = ({ search, readDraft }: DraftProps & { search: ReferenceSearch }) => {
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<{ query: string; options: ReferenceOption[]; more?: () => void }>();
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const options = new Map<string, ReferenceOption>();
    const seenPages = new Set<string>();
    let loading = false;
    const fetchPage = async (cursors?: ReadonlyMap<string, string>) => {
      if (loading || controller.signal.aborted) return;
      loading = true;
      const next = new Map<string, string>();
      const items = await search(query, controller.signal, { cursors, next }).catch(() => []);
      loading = false;
      if (controller.signal.aborted) return;
      for (const item of items) if (!options.has(item.id)) options.set(item.id, new ReferenceOption(item));
      const key = JSON.stringify([...next]);
      const more = next.size && !seenPages.has(key) ? () => void fetchPage(next) : undefined;
      seenPages.add(key);
      setResults({ query, options: groupOptions(options.values()), more });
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
          node.replace($createTextNode(`${option.suggestion.select(prefix, node.getTextContent())} `)).selectEnd();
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
    const onPaste = () => {
      const root = editor.getRootElement();
      const selection = root?.ownerDocument.getSelection();
      if (!root || !selection?.isCollapsed || !selection.anchorNode || !root.contains(selection.anchorNode)) return;
      const prefix = root.ownerDocument.createRange();
      prefix.selectNodeContents(root);
      prefix.setEnd(selection.anchorNode, selection.anchorOffset);
      beforePaste(prefix.toString().length);
    };
    return editor.registerRootListener((root, previous) => {
      previous?.removeEventListener("paste", onPaste, true);
      root?.addEventListener("paste", onPaste, true);
    });
  }, [editor, beforePaste]);
  return search ? <ReferenceMenu search={search} {...props} /> : null;
};
