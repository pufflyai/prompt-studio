import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { $createTextNode, COMMAND_PRIORITY_CRITICAL, COMMAND_PRIORITY_HIGH, KEY_DOWN_COMMAND } from "lexical";
import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ReferenceSearch } from "../../components/rich-text/shared/reference-context";
import { $referencePrefix } from "../../components/rich-text/shared/reference-prefix";
import {
  type ReferenceOption,
  type ReferenceResults,
  searchReferences,
} from "../../components/rich-text/shared/reference-results";
import { $createResourceReferenceNode } from "../../components/rich-text/shared/resource-reference-node";
import { ReferenceList } from "./reference-list";

export const MentionSearchContext = createContext<ReferenceSearch | undefined>(undefined);

const ReferenceMenu = ({ search }: { search: ReferenceSearch }) => {
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<ReferenceResults>();
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void searchReferences(query, search, controller.signal, setResults), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, search]);
  // Keep the last rows mounted, but never let Enter or Tab select a stale result.
  const pending = results?.query !== query || results.pending;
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
        const token = /(?:^|[\s(])@([\p{L}\p{N}_-]*)$/u.exec(text)?.[1];
        if (token === undefined) return null;
        return { leadOffset: text.length - token.length - 1, matchingString: token, replaceableString: `@${token}` };
      }}
      onSelectOption={(option, node, close) => {
        if (node) {
          const prefix = $referencePrefix(node);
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
// Proposal: the shipped plugin gains `@` beside `#`. This copy handles only `@`.
export const ReferenceMenuPlugin = () => {
  const search = useContext(MentionSearchContext);
  return search ? <ReferenceMenu search={search} /> : null;
};
