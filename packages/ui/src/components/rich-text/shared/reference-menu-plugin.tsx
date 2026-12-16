import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { $createTextNode, COMMAND_PRIORITY_CRITICAL, COMMAND_PRIORITY_HIGH, KEY_DOWN_COMMAND } from "lexical";
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CommandMenu } from "../prompt-input/plugins/command-menu-plugin";
import { type ReferenceSearch, ReferenceSearchContext, type ReferenceSuggestion } from "./reference-context";
import { $referencePrefix } from "./reference-prefix";

class ReferenceOption extends MenuOption {
  readonly command;
  readonly suggestion: ReferenceSuggestion;
  constructor(suggestion: ReferenceSuggestion) {
    super(suggestion.id);
    this.suggestion = suggestion;
    this.command = { name: suggestion.label, description: suggestion.description };
  }
}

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
      setResults({ query, options: [...options.values()], more });
    };
    const timer = setTimeout(() => void fetchPage(), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, search]);
  // Keep the last rows mounted, but never let Enter or Tab select a stale result.
  // An exact shorthand is already complete and Enter should send it.
  const pending = results?.query !== query;
  const rows = results?.options ?? [];
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (!pending || query === null) return;
    // A partial query must not submit the draft while the previous results are still visible.
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event) => {
        if (
          event.isComposing ||
          event.shiftKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          (event.key !== "Enter" && event.key !== "Tab")
        )
          return false;
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, pending, query]);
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
              <CommandMenu
                anchor={anchor}
                options={rows}
                reference={{
                  pending,
                  more: pending ? undefined : results?.more,
                  complete:
                    !pending &&
                    ((!rows.length && !results?.more) ||
                      ((selectedIndex ?? 0) === 0 &&
                        Boolean(rows[0]?.suggestion.exact) &&
                        !rows.slice(1).some((row) => row.suggestion.exact))),
                }}
                selectedIndex={selectedIndex}
                onHighlight={setHighlightedIndex}
                onSelect={(_, index) => selectOptionAndCleanUp(rows[index]!)}
              />,
              anchor.current,
            )
          : null
      }
    />
  );
};
export const ReferenceMenuPlugin = (props: DraftProps) => {
  const search = useContext(ReferenceSearchContext)?.search;
  return search ? <ReferenceMenu search={search} {...props} /> : null;
};
